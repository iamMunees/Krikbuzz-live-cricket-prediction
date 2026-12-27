import express, { Router } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { AskMatchApplicationService } from '../../src/application/services/AskMatchApplicationService';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { ChatApplicationService } from '../../src/application/services/ChatApplicationService';
import { PredictionApplicationService } from '../../src/application/services/PredictionApplicationService';
import { ProfileApplicationService } from '../../src/application/services/ProfileApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { ChatModerator } from '../../src/domain/ChatModerator';
import { computeMatchIntelligence } from '../../src/domain/MatchInsightsEngine';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { PushNotificationChannel } from '../../src/infrastructure/notification/push/PushNotificationChannel';
import { InMemoryChatRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryChatRepository';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryPredictionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPredictionRepository';
import { InMemoryPushSubscriptionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPushSubscriptionRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { SlidingWindowRateLimiter } from '../../src/infrastructure/security/SlidingWindowRateLimiter';
import { createAskController } from '../../src/interfaces/http/controllers/ask.controller';
import { authenticate, authorize } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createChatRouter } from '../../src/interfaces/http/routes/v1/chat.routes';
import { createMatchRouter } from '../../src/interfaces/http/routes/v1/match.routes';
import { createProfileRouter } from '../../src/interfaces/http/routes/v1/profile.routes';
import { validateAskBody } from '../../src/interfaces/http/validators/ask.validator';

describe('20 Match Intelligence, Coach, Profile, Achievements & Moderation features', () => {
  it('computes grounded intelligence, match report, coach Q&A, explain formulas, and full cycle replay ordering', async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(repo, repo, bus);
    await simulator.ensureDemoMatch();

    await simulator.simulateBall({ forcedOutcome: 4 });
    await simulator.simulateBall({ forcedOutcome: 1 });
    await simulator.simulateBall({ forcedOutcome: 0 });
    await simulator.simulateBall({ forcedOutcome: 6 });
    await simulator.simulateBall({ forcedOutcome: 0 });
    await simulator.simulateBall({ forcedOutcome: 1 }); // Over 0 completes: 12 runs
    await simulator.simulateBall({ forcedOutcome: 'W' });

    const match = (await repo.findById('demo'))!;
    const balls = await repo.getLatestBalls('demo', 50);
    const battingStats = await repo.getPlayerStats('demo', match.matchCycle, match.innings);
    const bowlingStats = await repo.getBowlerStats('demo', match.matchCycle, match.innings);

    const intel = computeMatchIntelligence({
      match,
      cycleBalls: balls,
      battingStats,
      bowlingStats,
    });

    expect(intel.momentum.battingTeamCode).toBe('IND');
    expect(intel.winProbability.battingTeamWinPct + intel.winProbability.bowlingTeamWinPct).toBe(
      100,
    );
    expect(intel.matchStats.dotBalls).toBe(2);
    expect(intel.matchStats.boundaries).toBe(2);
    expect(intel.wagonWheel.sectors.map((s) => s.zone)).toEqual([
      'Left',
      'Right',
      'Straight',
      'Behind',
    ]);
    expect(intel.pitchHeatMap.zones).toHaveLength(12);
    expect(intel.matchEvents.some((e) => e.type === 'WICKET')).toBe(true);
    expect(intel.matchReport.headline).toContain('India vs Australia');

    const dummyAi: IAIProvider = {
      name: 'mock',
      async generateText() {
        return { text: 'mock', provider: 'mock', model: 'mock', latencyMs: 1 };
      },
    };
    const askService = new AskMatchApplicationService(repo, dummyAi, bus, { ballQueryRepo: repo });
    const askController = createAskController(askService, {
      matchQueryRepo: repo,
      ballQueryRepo: repo,
    });
    const router = express.Router();
    router.use(
      '/matches',
      createMatchRouter({
        matchQueryRepo: repo,
        matchCommandRepo: repo,
        ballQueryRepo: repo,
        askHandler: [validateAskBody, askController.askMatch],
      }),
    );
    const app = createApp({ enableHttpLogger: false, extraApiRouter: router });

    const detailRes = await request(app).get('/api/v1/matches/demo');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.match.intelligence.winProbability).toBeDefined();

    const reportRes = await request(app).get('/api/v1/matches/demo/report');
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.report.summary).toContain('12/');

    const replayRes = await request(app).get('/api/v1/matches/demo/balls?cycle=current&order=asc');
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const rrDropRes = await request(app)
      .post('/api/v1/matches/demo/ask')
      .send({ question: 'Why did RR drop?' });
    expect(rrDropRes.status).toBe(200);
    expect(rrDropRes.body.answer).toContain('dot ball');

    const explainRes = await request(app)
      .post('/api/v1/matches/demo/ask')
      .send({ question: 'Why is RR calculated as Runs / Overs?' });
    expect(explainRes.status).toBe(200);
    expect(explainRes.body.answer).toContain('Run Rate = Runs / Overs');
  });

  it('sends Big Turning Point Web Push when RR drops below 7 at OverFinished', async () => {
    const pushRepo = new InMemoryPushSubscriptionRepository();
    const sent: Array<{ title: string; body: string }> = [];
    const pushChannel = new PushNotificationChannel({
      vapidPublicKey:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
      vapidPrivateKey: 'test-private-key-placeholder',
      repo: pushRepo,
      sender: async (_sub, payload) => {
        sent.push(JSON.parse(payload));
      },
    });
    await pushRepo.upsertSubscription({
      matchId: 'demo',
      endpoint: 'https://push.example/tp-user',
      p256dh: 'k1',
      auth: 'a1',
    });

    const bus = new EventBus();
    pushChannel.registerEventHandlers(bus);
    await bus.publish('OverFinished', {
      matchId: 'demo',
      matchCycle: 1,
      innings: 1,
      overNumber: 2,
      overRuns: 3,
      totalRuns: 16,
      totalWickets: 2,
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].title).toBe('Big Turning Point!');
    expect(sent[0].body).toContain('RR dropped below 7');
  });

  it('supports profile updates, achievements calculation, moderation dashboard & user ban/unban', async () => {
    const jwtSecret = 'integration_test_secret_32_characters_long';
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    await matchRepo.ensureDemoMatch();
    const predRepo = new InMemoryPredictionRepository(userRepo, matchRepo);
    const chatRepo = new InMemoryChatRepository(userRepo);
    const bus = new EventBus();
    const blacklist = new JwtBlacklistStore(() => null);

    const authService = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret,
      jwtExpires: '15m',
      refreshTokenDays: 7,
    });
    const fanAuth = await authService.signup({
      name: 'Ravi Fan',
      email: 'ravi@example.com',
      password: 'Password123!',
    });
    const adminUser = await userRepo.createUser({
      name: 'Mod Admin',
      email: 'mod@example.com',
      passwordHash: fanAuth.user.id,
      role: 'admin',
    });
    const adminAuth = await authService.signup({
      name: 'Mod Admin Live',
      email: 'modlive@example.com',
      password: 'Password123!',
    });
    // Upgrade modlive role in memory for test token
    const createdAdmin = (await userRepo.findByEmail('modlive@example.com'))!;
    createdAdmin.role = 'admin';
    const adminLogin = await authService.login({
      email: 'modlive@example.com',
      password: 'Password123!',
    });
    expect(adminUser).toBeDefined();
    expect(adminAuth.user.id).toBeDefined();

    const predService = new PredictionApplicationService(
      matchRepo,
      predRepo,
      predRepo,
      predRepo,
      predRepo,
      bus,
    );
    await predService.submitPrediction({
      userId: fanAuth.user.id,
      matchId: 'demo',
      overNumber: 1,
      bucket: '6-10',
    });

    const profileService = new ProfileApplicationService(userRepo, userRepo, predRepo, chatRepo);
    const moderator = new ChatModerator({
      name: 'mock',
      async generateText() {
        return { text: 'SAFE', provider: 'mock', model: 'm', latencyMs: 1 };
      },
    });
    const chatService = new ChatApplicationService(
      matchRepo,
      userRepo,
      chatRepo,
      chatRepo,
      new SlidingWindowRateLimiter(5, 10000),
      moderator,
      bus,
      { chatEnabled: true, aiEnabled: false },
      userRepo,
    );

    const requireAuth = authenticate({ jwtSecret, jwtBlacklist: blacklist });
    const requireAdmin = authorize('admin');

    const v1 = Router();
    v1.use('/profile', createProfileRouter(profileService, requireAuth));
    v1.use('/chat', createChatRouter(chatService, requireAuth, requireAdmin));
    const app = createApp({ enableHttpLogger: false, extraApiRouter: v1 });

    // Profile GET & PATCH favorite team
    const profPatch = await request(app)
      .patch('/api/v1/profile/me')
      .set('Authorization', `Bearer ${fanAuth.token}`)
      .send({ favoriteTeam: 'IND' });
    expect(profPatch.status).toBe(200);
    expect(profPatch.body.profile.favoriteTeam).toBe('IND');
    expect(profPatch.body.achievements.length).toBeGreaterThanOrEqual(4);

    // Blocked message gets tracked in moderation events without calling createMessage
    await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanAuth.token}`)
      .send({ matchId: 'demo', message: 'You are an idiot loser' })
      .expect(422);

    const modDash = await request(app)
      .get('/api/v1/chat/moderation')
      .set('Authorization', `Bearer ${adminLogin.token}`);
    expect(modDash.status).toBe(200);
    expect(modDash.body.blockedMessages).toHaveLength(1);
    expect(modDash.body.spamUsers).toHaveLength(1);

    // Ban fan user -> 403 on chat -> Unban -> 201 works again
    await request(app)
      .post(`/api/v1/chat/users/${fanAuth.user.id}/ban`)
      .set('Authorization', `Bearer ${adminLogin.token}`)
      .send({ banMinutes: 60, reason: 'Abusive language' })
      .expect(200);

    await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanAuth.token}`)
      .send({ matchId: 'demo', message: 'Nice batting!' })
      .expect(403);

    await request(app)
      .post(`/api/v1/chat/users/${fanAuth.user.id}/ban`)
      .set('Authorization', `Bearer ${adminLogin.token}`)
      .send({ unban: true })
      .expect(200);

    await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fanAuth.token}`)
      .send({ matchId: 'demo', message: 'Great match everyone!' })
      .expect(201);
  });
});
