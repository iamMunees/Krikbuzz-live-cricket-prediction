import { EventEmitter } from 'node:events';
import http from 'node:http';
import express from 'express';
import type Redis from 'ioredis';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createApp } from '../../src/app';
import { AskMatchApplicationService } from '../../src/application/services/AskMatchApplicationService';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { ChatApplicationService } from '../../src/application/services/ChatApplicationService';
import { CommentaryApplicationService } from '../../src/application/services/CommentaryApplicationService';
import { InningsSummaryApplicationService } from '../../src/application/services/InningsSummaryApplicationService';
import { PredictionApplicationService } from '../../src/application/services/PredictionApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { ChatModerator } from '../../src/domain/ChatModerator';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { RedisEventBridge } from '../../src/infrastructure/events/RedisEventBridge';
import { WebSocketNotificationChannel } from '../../src/infrastructure/notification/websocket/WebSocketNotificationChannel';
import { InMemoryChatRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryChatRepository';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryPredictionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPredictionRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { SlidingWindowRateLimiter } from '../../src/infrastructure/security/SlidingWindowRateLimiter';
import { authenticate } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createChatRouter } from '../../src/interfaces/http/routes/v1/chat.routes';
import { WebSocketHub } from '../../src/interfaces/ws/WebSocketHub';

const JWT_SECRET = 'g1-test-jwt-secret';

/**
 * In-memory Redis Pub/Sub & KV/ZSet broker shared across multiple simulated backend instances.
 */
class InMemoryRedisCluster {
  private readonly channels = new Map<string, Set<MockRedisClient>>();
  private readonly kv = new Map<string, { value: string; expiresAt: number }>();
  private readonly zsets = new Map<string, Map<string, number>>();

  createClient(): Redis {
    return new MockRedisClient(this) as unknown as Redis;
  }

  subscribeClient(channel: string, client: MockRedisClient): void {
    const subs = this.channels.get(channel) ?? new Set<MockRedisClient>();
    subs.add(client);
    this.channels.set(channel, subs);
  }

  unsubscribeAll(client: MockRedisClient): void {
    for (const subs of this.channels.values()) {
      subs.delete(client);
    }
  }

  publish(channel: string, raw: string): number {
    const subs = this.channels.get(channel);
    if (!subs) return 0;
    const targets = Array.from(subs);
    queueMicrotask(() => {
      for (const client of targets) {
        if (client.status === 'ready') {
          client.emit('message', channel, raw);
        }
      }
    });
    return targets.length;
  }

  setKey(key: string, value: string, mode?: string, ttl?: number, nx?: string): 'OK' | null {
    const now = Date.now();
    const existing = this.kv.get(key);
    if (existing && existing.expiresAt > now && nx === 'NX') {
      return null;
    }
    const ttlMs = mode === 'EX' ? (ttl ?? 1) * 1000 : mode === 'PX' ? (ttl ?? 1) : 60_000;
    this.kv.set(key, { value, expiresAt: now + ttlMs });
    return 'OK';
  }

  getKey(key: string): string | null {
    const entry = this.kv.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.kv.delete(key);
      return null;
    }
    return entry.value;
  }

  getZSet(key: string): Map<string, number> {
    let set = this.zsets.get(key);
    if (!set) {
      set = new Map<string, number>();
      this.zsets.set(key, set);
    }
    return set;
  }
}

class MockRedisClient extends EventEmitter {
  status = 'wait';

  constructor(private readonly cluster: InMemoryRedisCluster) {
    super();
  }

  async connect(): Promise<void> {
    this.status = 'ready';
    this.emit('ready');
  }

  async subscribe(channel: string): Promise<number> {
    this.cluster.subscribeClient(channel, this);
    return 1;
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.cluster.publish(channel, message);
  }

  async set(
    key: string,
    value: string,
    mode?: string,
    ttl?: number,
    nx?: string,
  ): Promise<'OK' | null> {
    return this.cluster.setKey(key, value, mode, ttl, nx);
  }

  async get(key: string): Promise<string | null> {
    return this.cluster.getKey(key);
  }

  async zrem(key: string, member: string): Promise<number> {
    const deleted = this.cluster.getZSet(key).delete(member);
    return deleted ? 1 : 0;
  }

  multi() {
    const ops: Array<() => unknown> = [];
    const chain = {
      zremrangebyscore: (key: string, min: number, max: number) => {
        ops.push(() => {
          const set = this.cluster.getZSet(key);
          let removed = 0;
          for (const [m, score] of set.entries()) {
            if (score >= min && score <= max) {
              set.delete(m);
              removed += 1;
            }
          }
          return removed;
        });
        return chain;
      },
      zcard: (key: string) => {
        ops.push(() => this.cluster.getZSet(key).size);
        return chain;
      },
      zadd: (key: string, score: number, member: string) => {
        ops.push(() => {
          this.cluster.getZSet(key).set(member, score);
          return 1;
        });
        return chain;
      },
      pexpire: () => {
        ops.push(() => 1);
        return chain;
      },
      exec: async (): Promise<Array<[null, unknown]>> => ops.map((fn) => [null, fn()]),
    };
    return chain;
  }

  async quit(): Promise<'OK'> {
    this.status = 'end';
    this.cluster.unsubscribeAll(this);
    return 'OK';
  }

  disconnect(): void {
    this.status = 'end';
    this.cluster.unsubscribeAll(this);
  }
}

interface SharedStores {
  matchRepo: InMemoryMatchRepository;
  userRepo: InMemoryUserRepository;
  predictionRepo: InMemoryPredictionRepository;
  chatRepo: InMemoryChatRepository;
  redisCluster: InMemoryRedisCluster;
}

async function bootBackendInstance(params: {
  name: string;
  stores: SharedStores;
  commentaryProvider: IAIProvider;
  summaryProvider: IAIProvider;
  askProvider: IAIProvider;
}) {
  const { matchRepo, userRepo, predictionRepo, chatRepo, redisCluster } = params.stores;
  const eventBus = new EventBus();
  const redisBridge = new RedisEventBridge('redis://cluster:6379', {
    createClient: () => redisCluster.createClient(),
  });
  const getRedisClient = () => redisBridge.getClient();

  const jwtBlacklist = new JwtBlacklistStore(getRedisClient);
  const rateLimiter = new SlidingWindowRateLimiter(5, 10_000, getRedisClient);
  const authService = new AuthApplicationService(userRepo, userRepo, jwtBlacklist, {
    jwtSecret: JWT_SECRET,
    jwtExpires: '1h',
    refreshTokenDays: 7,
    bcryptRounds: 4,
  });

  const simulator = new SimulatorApplicationService(matchRepo, matchRepo, eventBus, {
    maxOvers: 1,
    maxWickets: 10,
  });
  const predictionService = new PredictionApplicationService(
    matchRepo,
    predictionRepo,
    predictionRepo,
    predictionRepo,
    predictionRepo,
    eventBus,
  );
  const commentaryService = new CommentaryApplicationService(
    matchRepo,
    params.commentaryProvider,
    eventBus,
  );
  const summaryService = new InningsSummaryApplicationService(
    matchRepo,
    matchRepo,
    params.summaryProvider,
    eventBus,
  );
  const askService = new AskMatchApplicationService(matchRepo, params.askProvider, eventBus);
  const chatService = new ChatApplicationService(
    matchRepo,
    userRepo,
    chatRepo,
    chatRepo,
    rateLimiter,
    new ChatModerator(null, 150),
    eventBus,
  );

  predictionService.registerEventHandlers();
  commentaryService.registerEventHandlers();
  summaryService.registerEventHandlers();
  askService.registerEventHandlers();

  const router = express.Router();
  const requireAuth = authenticate({ jwtSecret: JWT_SECRET, jwtBlacklist });
  router.use('/chat', createChatRouter(chatService, requireAuth));

  const app = createApp({
    enableHttpLogger: false,
    extraApiRouter: router,
    readinessProbe: async () => ({
      databaseConnected: true,
      redisStatus: redisBridge.getHealthStatus(),
    }),
  });

  const server = http.createServer(app);
  const hub = new WebSocketHub(matchRepo, matchRepo, matchRepo, { heartbeatMs: 30_000 });
  hub.attach(server);
  new WebSocketNotificationChannel(hub).registerEventHandlers(eventBus);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error(`${params.name} failed to bind ephemeral port`);
  }

  // Matches server.ts ordering: Redis connects AFTER container + HTTP/WS setup.
  const connected = await redisBridge.connect(eventBus);
  expect(connected).toBe(true);

  return {
    port: addr.port,
    app,
    server,
    hub,
    eventBus,
    redisBridge,
    jwtBlacklist,
    authService,
    simulator,
    predictionService,
    commentaryService,
    summaryService,
    askService,
    shutdown: async () => {
      await hub.close();
      await commentaryService.shutdown();
      await redisBridge.disconnect();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function connectWs(
  url: string,
): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

describe('G1 Multi-Instance WebSocket Scaling with Redis Pub/Sub', () => {
  it('G1 TC-6 & TC-7: fans out balls, commentary, chat, leaderboard, and G2 summaries across 2 backends without duplicate side-effects and survives Backend-1 shutdown', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    await matchRepo.ensureDemoMatch({ maxOvers: 1, maxWickets: 10 });

    const stores: SharedStores = {
      matchRepo,
      userRepo,
      predictionRepo: new InMemoryPredictionRepository(userRepo),
      chatRepo: new InMemoryChatRepository(userRepo),
      redisCluster: new InMemoryRedisCluster(),
    };

    let commentaryCalls = 0;
    let summaryCalls = 0;
    let askCalls = 0;

    const commentaryProvider: IAIProvider = {
      name: 'g1-commentary',
      async generateText() {
        commentaryCalls += 1;
        return {
          text: 'Crisp strike through the gap.',
          provider: 'g1-commentary',
          model: 'flash-free',
          latencyMs: 2,
        };
      },
    };
    const summaryProvider: IAIProvider = {
      name: 'g1-summary',
      async generateText() {
        summaryCalls += 1;
        return {
          text: '- Grounded highlight one.\n- Grounded highlight two.\n- Grounded highlight three.',
          provider: 'g1-summary',
          model: 'flash-free',
          latencyMs: 3,
        };
      },
    };
    const askProvider: IAIProvider = {
      name: 'g1-ask',
      async generateText(req) {
        askCalls += 1;
        return {
          text: `Grounded: ${req.userPrompt}`,
          provider: 'g1-ask',
          model: 'flash-free',
          latencyMs: 2,
        };
      },
    };

    const backend1 = await bootBackendInstance({
      name: 'backend-1',
      stores,
      commentaryProvider,
      summaryProvider,
      askProvider,
    });
    const backend2 = await bootBackendInstance({
      name: 'backend-2',
      stores,
      commentaryProvider,
      summaryProvider,
      askProvider,
    });

    try {
      // Extended /health confirms Redis connected on both instances
      const h1 = await request(backend1.app).get('/health');
      const h2 = await request(backend2.app).get('/health');
      expect(h1.status).toBe(200);
      expect(h1.body).toMatchObject({ status: 'ok', database: 'connected', redis: 'connected' });
      expect(h2.status).toBe(200);
      expect(h2.body).toMatchObject({ status: 'ok', database: 'connected', redis: 'connected' });

      const fan = await backend1.authService.signup({
        name: 'ScaleFan',
        email: 'scalefan@test.com',
        password: 'Password@123',
      });

      // Warm Ask Match cache on Backend-2 so we can verify cross-instance invalidation when Backend-1 bowls a ball
      await backend2.askService.ask('demo', 'Current score?');
      expect(askCalls).toBe(1);

      // Submit prediction for Over 0 (bucket 0-5) on Backend-2 before first ball
      await backend2.predictionService.submitPrediction({
        userId: fan.user.id,
        matchId: 'demo',
        overNumber: 0,
        bucket: '0-5',
      });

      // Connect WS clients to BOTH Backend-1 and Backend-2
      const clientB1 = await connectWs(`ws://127.0.0.1:${backend1.port}/ws?matchId=demo`);
      const clientB2A = await connectWs(`ws://127.0.0.1:${backend2.port}/ws?matchId=demo`);
      const clientB2B = await connectWs(`ws://127.0.0.1:${backend2.port}/ws?matchId=demo`);

      // Simulate 1 ball on Backend-1 -> both instances' clients receive seq #1 under 1s
      const startMs = Date.now();
      await backend1.simulator.simulateBall({ forcedOutcome: 1 });
      await new Promise((r) => setTimeout(r, 80));
      expect(Date.now() - startMs).toBeLessThan(1000);

      for (const c of [clientB1, clientB2A, clientB2B]) {
        const balls = c.messages.filter((m) => m.type === 'ball');
        expect(balls).toHaveLength(1);
        expect(balls[0]).toMatchObject({
          type: 'ball',
          seq: 1,
          runs: 1,
          over: 0,
          ball: 1,
          score: { runs: 1, wickets: 0 },
        });
        const comms = c.messages.filter((m) => m.type === 'commentary');
        expect(comms).toHaveLength(1);
        expect(comms[0]).toMatchObject({ type: 'commentary', seq: 1 });
      }

      // Ask cache on Backend-2 must have been invalidated by BallCreated over Redis Pub/Sub
      await backend2.askService.ask('demo', 'Current score?');
      expect(askCalls).toBe(2);

      // Finish Over 0 (remaining 5 balls = 0 runs each -> over total 1 run => exact 0-5 bucket = 10 pts)
      for (let i = 0; i < 5; i++) {
        await backend1.simulator.simulateBall({ forcedOutcome: 0 });
      }
      await new Promise((r) => setTimeout(r, 120));

      // Verify zero duplicate AI worker execution or duplicate prediction scoring across instances
      expect(commentaryCalls).toBe(6);
      expect(summaryCalls).toBe(1);

      const leaderboardB2 = await backend2.predictionService.getLeaderboard('demo');
      expect(leaderboardB2).toHaveLength(1);
      expect(leaderboardB2[0].totalPoints).toBe(10); // Exact 10 points (NOT 20 double-scored!)
      expect(leaderboardB2[0].correctPredictions).toBe(1);

      for (const c of [clientB1, clientB2A, clientB2B]) {
        expect(c.messages.filter((m) => m.type === 'ball').map((m) => m.seq)).toEqual([
          1, 2, 3, 4, 5, 6,
        ]);
        expect(c.messages.filter((m) => m.type === 'leaderboard').length).toBeGreaterThanOrEqual(1);
        const summaries = c.messages.filter((m) => m.type === 'inningsSummary');
        expect(summaries).toHaveLength(1);
        expect(summaries[0]).toMatchObject({ type: 'inningsSummary', innings: 1 });
        expect(summaries[0].highlights).toHaveLength(3);
      }

      // Verify Redis-backed lazy JWT blacklist & shared sliding-window chat rate limit across instances
      await backend1.jwtBlacklist.revoke('jti-shared-123', 60);
      expect(await backend2.jwtBlacklist.isRevoked('jti-shared-123')).toBe(true);

      // Send 5 chat messages routed to Backend-1 -> Backend-2 enforces 6th = 429 & broadcasts to Backend-1 WS
      for (let i = 0; i < 5; i++) {
        const res = await request(backend1.app)
          .post('/api/v1/chat')
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ message: `Cheer ${i + 1}` });
        expect(res.status).toBe(201);
      }
      const rateLimitedOnB2 = await request(backend2.app)
        .post('/api/v1/chat')
        .set('Authorization', `Bearer ${fan.token}`)
        .send({ message: 'Too many cheers' });
      expect(rateLimitedOnB2.status).toBe(429);

      await new Promise((r) => setTimeout(r, 40));
      expect(clientB1.messages.filter((m) => m.type === 'chat')).toHaveLength(5);
      expect(clientB2A.messages.filter((m) => m.type === 'chat')).toHaveLength(5);

      // G1 TC-7: Shut down Backend-1 completely -> Backend-2 continues serving, replaying, & broadcasting
      clientB1.ws.close();
      await backend1.shutdown();

      const reconnectedClient = await connectWs(
        `ws://127.0.0.1:${backend2.port}/ws?matchId=demo&since=5`,
      );
      await new Promise((r) => setTimeout(r, 50));

      await backend2.simulator.simulateBall({ forcedOutcome: 6 });
      await new Promise((r) => setTimeout(r, 80));

      const reconnectedSeqs = reconnectedClient.messages
        .filter((m) => m.type === 'ball')
        .map((m) => m.seq);
      expect(reconnectedSeqs).toEqual([6, 7]);
      expect(clientB2A.messages.filter((m) => m.type === 'ball').map((m) => m.seq)).toEqual([
        1, 2, 3, 4, 5, 6, 7,
      ]);

      const healthB2AfterB1Down = await request(backend2.app).get('/health');
      expect(healthB2AfterB1Down.status).toBe(200);
      expect(healthB2AfterB1Down.body).toMatchObject({ status: 'ok', redis: 'connected' });

      reconnectedClient.ws.close();
      clientB2A.ws.close();
      clientB2B.ws.close();
    } finally {
      await backend1.shutdown().catch(() => undefined);
      await backend2.shutdown();
    }
  });
});
