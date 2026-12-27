import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { ChatApplicationService } from '../../src/application/services/ChatApplicationService';
import { ChatModerator } from '../../src/domain/ChatModerator';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryChatRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryChatRepository';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { SlidingWindowRateLimiter } from '../../src/infrastructure/security/SlidingWindowRateLimiter';
import { authenticate } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createChatRouter } from '../../src/interfaces/http/routes/v1/chat.routes';

const JWT_SECRET = 'test-chat-secret';

async function setupChatTest(options?: {
  aiProvider?: IAIProvider;
  windowMs?: number;
  throwOnCreate?: boolean;
}) {
  const userRepo = new InMemoryUserRepository();
  const matchRepo = new InMemoryMatchRepository();
  await matchRepo.ensureDemoMatch();

  const chatRepo = new InMemoryChatRepository(userRepo);
  if (options?.throwOnCreate) {
    chatRepo.createMessage = async () => {
      throw new Error('DB connection lost');
    };
  }

  const bus = new EventBus();
  const blacklist = new JwtBlacklistStore();
  const authService = new AuthApplicationService(userRepo, userRepo, blacklist, {
    jwtSecret: JWT_SECRET,
    jwtExpires: '1h',
    refreshTokenDays: 7,
    bcryptRounds: 4,
  });

  const moderator = new ChatModerator(options?.aiProvider ?? null, 150);
  const limiter = new SlidingWindowRateLimiter(5, options?.windowMs ?? 10000);
  const chatService = new ChatApplicationService(
    matchRepo,
    userRepo,
    chatRepo,
    chatRepo,
    limiter,
    moderator,
    bus,
  );

  const requireAuth = authenticate({ jwtSecret: JWT_SECRET, jwtBlacklist: blacklist });
  const router = express.Router();
  router.use('/chat', createChatRouter(chatService, requireAuth));
  const app = createApp({ enableHttpLogger: false, extraApiRouter: router });

  const fan = await authService.signup({
    name: 'Munees',
    email: 'munees@test.com',
    password: 'Password@123',
  });

  return { app, bus, chatRepo, fanToken: fan.token, fanId: fan.user.id };
}

describe('Fan Chat System (M5 / Stage 6 TC-1..TC-15)', () => {
  it('TC-1..TC-5: enforces JWT, valid message 201, trimmed spaces, empty 400, >250 chars 400', async () => {
    const { app, bus, fanToken } = await setupChatTest();
    const broadcasts: Array<Record<string, unknown>> = [];
    bus.subscribe('ChatBroadcast', (ev) => {
      broadcasts.push(ev as unknown as Record<string, unknown>);
    });

    // TC-1 Missing JWT
    expect((await request(app).post('/api/v1/chat').send({ message: 'Hi' })).status).toBe(401);

    // TC-2 Expired JWT
    const expired = jwt.sign({ email: 'a@b.com', role: 'fan' }, JWT_SECRET, {
      subject: 'u1',
      expiresIn: -5,
    });
    expect(
      (
        await request(app)
          .post('/api/v1/chat')
          .set('Authorization', `Bearer ${expired}`)
          .send({ message: 'Hi' })
      ).status,
    ).toBe(401);

    // TC-4 Empty message -> 400
    expect(
      (
        await request(app)
          .post('/api/v1/chat')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ matchId: 'demo', message: '   ' })
      ).status,
    ).toBe(400);

    // TC-5 251 characters -> 400
    expect(
      (
        await request(app)
          .post('/api/v1/chat')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ matchId: 'demo', message: 'a'.repeat(251) })
      ).status,
    ).toBe(400);

    // TC-3 Valid message with surrounding spaces -> 201 & trimmed
    const ok = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: '   Amazing Shot!   ' });
    expect(ok.status).toBe(201);
    expect(ok.body.message.text).toBe('Amazing Shot!');
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatchObject({ user: 'Munees', text: 'Amazing Shot!' });
  });

  it('TC-6..TC-8: enforces 5 messages per window (429 on 6th) and resets after window', async () => {
    const { app, fanToken } = await setupChatTest({ windowMs: 150 });

    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ matchId: 'demo', message: `Msg ${i}` });
      expect(res.status).toBe(201);
    }

    const sixth = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'Msg 6' });
    expect(sixth.status).toBe(429);

    await new Promise((r) => setTimeout(r, 170));
    const afterReset = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'Msg after cooldown' });
    expect(afterReset.status).toBe(201);
  });

  it('TC-9..TC-11: rejects abusive messages with 422 without saving and falls back on AI timeout', async () => {
    const blockProvider: IAIProvider = {
      name: 'mock-mod',
      async generateText(req) {
        if (req.userPrompt.includes('toxic')) {
          return { text: 'BLOCK', provider: 'mock', model: 'm', latencyMs: 1 };
        }
        return { text: 'ALLOW', provider: 'mock', model: 'm', latencyMs: 1 };
      },
    };

    const { app, chatRepo, fanToken } = await setupChatTest({ aiProvider: blockProvider });

    // Local blocklist -> 422
    const localBlocked = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'You are stupid' });
    expect(localBlocked.status).toBe(422);

    // AI BLOCK -> 422
    const aiBlocked = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'Very toxic behavior' });
    expect(aiBlocked.status).toBe(422);

    // Clean message -> 201
    const clean = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'What a catch!' });
    expect(clean.status).toBe(201);
    expect(await chatRepo.getRecentMessages('demo')).toHaveLength(1);

    // TC-11 Slow/failing AI falls back cleanly without crashing
    const timeoutProvider: IAIProvider = {
      name: 'timeout-mod',
      async generateText() {
        throw new Error('Request timed out');
      },
    };
    const timeoutCtx = await setupChatTest({ aiProvider: timeoutProvider });
    const fallbackRes = await request(timeoutCtx.app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${timeoutCtx.fanToken}`)
      .send({ matchId: 'demo', message: 'Great bowling!' });
    expect(fallbackRes.status).toBe(201);
  });

  it('TC-14: broadcasts nothing when database persistence fails', async () => {
    const { app, bus, fanToken } = await setupChatTest({ throwOnCreate: true });
    const broadcasts: unknown[] = [];
    bus.subscribe('ChatBroadcast', (ev) => {
      broadcasts.push(ev);
    });

    const res = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ matchId: 'demo', message: 'Great shot' });
    expect(res.status).toBe(500);
    expect(broadcasts).toHaveLength(0);
  });
});
