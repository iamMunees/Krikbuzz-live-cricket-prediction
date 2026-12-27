import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { Router } from 'express';
import request from 'supertest';
import WebSocket from 'ws';
import { createApp } from '../../src/app';
import { AdminApplicationService } from '../../src/application/services/AdminApplicationService';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { ChatApplicationService } from '../../src/application/services/ChatApplicationService';
import { FeedIngestionApplicationService } from '../../src/application/services/FeedIngestionApplicationService';
import { PredictionApplicationService } from '../../src/application/services/PredictionApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { ChatModerator } from '../../src/domain/ChatModerator';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { OutboxRelay } from '../../src/infrastructure/events/OutboxRelay';
import { RedisEventBridge } from '../../src/infrastructure/events/RedisEventBridge';
import { ExternalFeedPoller } from '../../src/infrastructure/feeds/ExternalFeedPoller';
import { PushNotificationChannel } from '../../src/infrastructure/notification/push/PushNotificationChannel';
import { MetricsRegistry } from '../../src/infrastructure/observability/metrics';
import { AuditCommandRepository } from '../../src/infrastructure/repositories/AuditCommandRepository';
import { InMemoryChatRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryChatRepository';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryPredictionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPredictionRepository';
import { InMemoryPushSubscriptionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPushSubscriptionRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { MatchScheduler } from '../../src/infrastructure/scheduler/MatchScheduler';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { SlidingWindowRateLimiter } from '../../src/infrastructure/security/SlidingWindowRateLimiter';
import { authenticate, authorize } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createAdminRouter } from '../../src/interfaces/http/routes/v1/admin.routes';
import { createAuthRouter } from '../../src/interfaces/http/routes/v1/auth.routes';
import { createChatRouter } from '../../src/interfaces/http/routes/v1/chat.routes';
import { createMatchRouter } from '../../src/interfaces/http/routes/v1/match.routes';
import { createNotificationRouter } from '../../src/interfaces/http/routes/v1/notification.routes';
import { WebSocketHub } from '../../src/interfaces/ws/WebSocketHub';
import { LockedError } from '../../src/shared/errors/AppError';

const TEST_SECRET = 'hardening-test-secret-minimum-32-chars!!';

describe('Production Hardening Verification Suite', () => {
  it('makes prediction acceptance atomic with Ball 1 lock under concurrency', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predRepo = new InMemoryPredictionRepository(userRepo, matchRepo);
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus);

    matchRepo.setFirstBallLockHook((p) => {
      void predRepo.lockOpenPredictions(p);
    });

    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus, {
      outboxRelay,
    });
    await simulator.ensureDemoMatch();

    const predService = new PredictionApplicationService(
      matchRepo,
      predRepo,
      predRepo,
      predRepo,
      predRepo,
      bus,
    );
    predService.registerEventHandlers();

    // Force the exact TOCTOU window: submitPrediction reads 0.0 (OPEN) while Ball 1 already holds
    // the match lock, queues behind Ball 1, and must reject with LockedError after Ball 1 commits.
    let releaseBall1Lock!: () => void;
    const origRun = matchRepo.runWithMatchLock.bind(matchRepo);
    let intercepted = false;
    const ball1EnteredLock = new Promise<void>((resolve) => {
      matchRepo.runWithMatchLock = async <T>(matchId: string, fn: () => Promise<T>): Promise<T> => {
        if (!intercepted && matchId === 'demo') {
          intercepted = true;
          return origRun(matchId, async () => {
            resolve();
            await new Promise<void>((r) => {
              releaseBall1Lock = r;
            });
            return fn();
          });
        }
        return origRun(matchId, fn);
      };
    });

    const simPromise = simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    await ball1EnteredLock;

    const predPromise = predService.submitPrediction({
      userId: 'user-race-1',
      matchId: 'demo',
      overNumber: 0,
      bucket: '6-10',
    });

    await new Promise((r) => setTimeout(r, 15));
    releaseBall1Lock();

    const [simOutcome, predOutcome] = await Promise.allSettled([simPromise, predPromise]);
    expect(simOutcome.status).toBe('fulfilled');
    expect(predOutcome.status).toBe('rejected');
    if (predOutcome.status === 'rejected') {
      expect(predOutcome.reason).toBeInstanceOf(LockedError);
    }

    const stored = await predRepo.listByUser('user-race-1', 'demo', 1);
    expect(stored).toHaveLength(0);

    // Reverse ordering check: prediction submitted right before over 1 Ball 1 is locked atomically with Ball 1.
    await predService.submitPrediction({
      userId: 'user-race-2',
      matchId: 'demo',
      overNumber: 1,
      bucket: '6-10',
    });
    for (let i = 0; i < 6; i += 1) {
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    }
    const over1Preds = await predRepo.listByUser('user-race-2', 'demo', 1);
    expect(over1Preds).toHaveLength(1);
    expect(over1Preds[0].status).toBe('LOCKED');
  });

  it('persists outbox events, retries failed dispatches, and prevents double-scoring', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predRepo = new InMemoryPredictionRepository(userRepo, matchRepo);
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus);

    matchRepo.setFirstBallLockHook((p) => {
      void predRepo.lockOpenPredictions(p);
    });

    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus, { outboxRelay });
    await simulator.ensureDemoMatch();

    const predService = new PredictionApplicationService(
      matchRepo,
      predRepo,
      predRepo,
      predRepo,
      predRepo,
      bus,
    );
    predService.registerEventHandlers();

    const user = await userRepo.createUser({
      name: 'Durable Fan',
      email: 'durable@test.com',
      passwordHash: 'hash',
      role: 'fan',
    });

    await predService.submitPrediction({
      userId: user.id,
      matchId: 'demo',
      overNumber: 1,
      bucket: '6-10',
    });

    // Inject transient handler failure on BallCreated so initial drain keeps it pending in outbox.
    let failOnce = true;
    bus.subscribe('BallCreated', async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Simulated downstream outage');
      }
    });

    await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    const pendingBeforeRetry = await matchRepo.listPendingOutboxEvents(50);
    expect(pendingBeforeRetry.length).toBeGreaterThan(0);
    expect(pendingBeforeRetry[0].attempts).toBe(1);

    const drained = await outboxRelay.drainOnce();
    expect(drained).toBeGreaterThan(0);
    const pendingAfterRetry = await matchRepo.listPendingOutboxEvents(50);
    expect(pendingAfterRetry).toHaveLength(0);

    // Finish over 0 -> play all 6 balls of over 1 scoring 6 runs total -> over 1 gets 10 points ONCE.
    for (let i = 0; i < 5; i += 1) {
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    }
    for (let i = 0; i < 6; i += 1) {
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    }

    // Re-publish duplicate OverFinished event to prove idempotent scoring guard (`status !== 'SCORED'`).
    await bus.publish('OverFinished', {
      matchId: 'demo',
      matchCycle: 1,
      innings: 1,
      overNumber: 1,
      overRuns: 6,
      totalRuns: 12,
      totalWickets: 0,
    });

    const board = await predRepo.getTopEntries('demo', 1, 10);
    expect(board).toHaveLength(1);
    expect(board[0].totalPoints).toBe(10);
    expect(board[0].correctPredictions).toBe(1);
  });

  it('allocates globally unique ball sequences across concurrent multi-match writes', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
    await simulator.ensureMatch('demo');
    await simulator.ensureMatch('mi-vs-csk');

    const [r1, r2, r3] = await Promise.all([
      simulator.simulateBall({ matchId: 'demo', forcedOutcome: 4 }),
      simulator.simulateBall({ matchId: 'mi-vs-csk', forcedOutcome: 6 }),
      simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 }),
    ]);

    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(r3).not.toBeNull();
    const seqs = [r1!.ball.seq, r2!.ball.seq, r3!.ball.seq];
    expect(new Set(seqs).size).toBe(3);
  });

  it('ingests external scored feed idempotently with extras, non-striker run-out, and FINISHED state', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus);
    const feed = new FeedIngestionApplicationService(matchRepo, matchRepo, bus, { outboxRelay });

    await matchRepo.ensureMatch('feed-1', {
      status: 'LIVE',
      dataSource: 'OFFICIAL_FEED',
      maxOvers: 1,
      maxWickets: 2,
      currentBatsman: 'Virat Kohli',
      nonStriker: 'Rohit Sharma',
      currentBowler: 'Pat Cummins',
    });

    // 1. Wide -> extra runs counted, legal ball count remains 0.
    const wideRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-wide-1',
      sourceTimestamp: '2026-12-26T10:00:01.000Z',
      runsOffBat: 0,
      extraType: 'WIDE',
    });
    expect(wideRes.match.runs).toBe(1);
    expect(wideRes.match.ballNumber).toBe(0);
    expect(wideRes.ball.isLegalDelivery).toBe(false);

    // Re-send same sourceEventId -> idempotent replay (does not double-add runs).
    const replayRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-wide-1',
      sourceTimestamp: '2026-12-26T10:00:01.000Z',
      runsOffBat: 0,
      extraType: 'WIDE',
    });
    expect(replayRes.idempotentReplay).toBe(true);
    expect(replayRes.match.runs).toBe(1);

    // 2. No-ball + boundary -> 5 runs added, still 0 legal balls.
    const nbRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-nb-1',
      sourceTimestamp: '2026-12-26T10:00:05.000Z',
      runsOffBat: 4,
      extraType: 'NO_BALL',
    });
    expect(nbRes.match.runs).toBe(6);
    expect(nbRes.match.ballNumber).toBe(0);

    // 3. Bye -> 1 run added, advances to 0.1.
    const byeRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-bye-1',
      sourceTimestamp: '2026-12-26T10:00:10.000Z',
      runsOffBat: 0,
      extraType: 'BYE',
      extras: 1,
    });
    expect(byeRes.match.runs).toBe(7);
    expect(byeRes.match.ballNumber).toBe(1);

    // 4. Non-striker run-out -> increments wickets, does NOT credit bowler with wicket, replaces non-striker.
    const roRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-ro-1',
      sourceTimestamp: '2026-12-26T10:00:15.000Z',
      runsOffBat: 0,
      wicket: true,
      dismissalType: 'RUN_OUT',
      outBatter: 'NON_STRIKER',
    });
    expect(roRes.match.wickets).toBe(1);
    expect(roRes.match.currentBatsman).toBe('Virat Kohli');
    expect(roRes.match.nonStriker).not.toBe('Rohit Sharma');
    const bowlerStats = await matchRepo.getBowlerStats('feed-1', 1, 1);
    expect(bowlerStats[0].wickets).toBe(0);

    // 5. All-out in innings 1 -> innings break -> chase 8 runs in innings 2 -> reaches FINISHED without auto-restarting.
    await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-w-2',
      sourceTimestamp: '2026-12-26T10:00:20.000Z',
      runsOffBat: 0,
      wicket: true,
      dismissalType: 'BOWLED',
    });
    await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-chase-6',
      sourceTimestamp: '2026-12-26T10:05:00.000Z',
      runsOffBat: 6,
    });
    const finishRes = await feed.ingestBall({
      matchId: 'feed-1',
      sourceEventId: 'evt-chase-2',
      sourceTimestamp: '2026-12-26T10:05:10.000Z',
      runsOffBat: 2,
    });
    expect(finishRes.match.status).toBe('FINISHED');
    expect(finishRes.match.matchCycle).toBe(1);
    expect(finishRes.match.dataSource).toBe('OFFICIAL_FEED');
  });

  it('persists deterministic scheduledAt for UPCOMING fixtures and promotes them to LIVE durably', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
    const scheduler = new MatchScheduler(simulator, 3000, undefined, ['demo'], {
      matchCommandRepo: matchRepo,
      simulatorEnabled: false,
    });

    const v1 = Router();
    v1.use(
      '/matches',
      createMatchRouter({
        matchQueryRepo: matchRepo,
        matchCommandRepo: matchRepo,
        ballQueryRepo: matchRepo,
      }),
    );
    const app = createApp({ extraApiRouter: v1 });

    const firstList = await request(app).get('/api/v1/matches');
    expect(firstList.status).toBe(200);
    const engFirst = (
      firstList.body.upcomingMatches as Array<{ id: string; scheduledAt: string }>
    ).find((m) => m.id === 'eng-vs-sa');
    expect(engFirst?.scheduledAt).toBe('2026-12-26T14:00:00.000Z');

    // Repeated requests return the identical scheduled timestamp.
    const secondList = await request(app).get('/api/v1/matches');
    const engSecond = (
      secondList.body.upcomingMatches as Array<{ id: string; scheduledAt: string }>
    ).find((m) => m.id === 'eng-vs-sa');
    expect(engSecond?.scheduledAt).toBe(engFirst?.scheduledAt);

    // Promote due fixtures after 14:00 UTC -> UPCOMING moves cleanly into LIVE matches list.
    await scheduler.runSingleTick(new Date('2026-12-26T14:05:00.000Z'));

    const afterPromotionList = await request(app).get('/api/v1/matches');
    const liveIds = (afterPromotionList.body.matches as Array<{ id: string }>).map((m) => m.id);
    const remainingUpcomingIds = (
      afterPromotionList.body.upcomingMatches as Array<{ id: string }>
    ).map((m) => m.id);
    expect(liveIds).toContain('eng-vs-sa');
    expect(remainingUpcomingIds).not.toContain('eng-vs-sa');

    const engDetail = await request(app).get('/api/v1/matches/eng-vs-sa');
    expect(engDetail.status).toBe(200);
    expect(engDetail.body.match.status).toBe('LIVE');
  });

  it('atomically consumes refresh tokens so concurrent refreshes cannot double-rotate', async () => {
    const userRepo = new InMemoryUserRepository();
    const blacklist = new JwtBlacklistStore();
    const auth = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret: TEST_SECRET,
      jwtExpires: '1h',
      refreshTokenDays: 7,
      bcryptRounds: 4,
    });

    const signedUp = await auth.signup({
      name: 'Race Tester',
      email: 'refresh-race@test.com',
      password: 'Password@123',
    });

    const [a, b] = await Promise.allSettled([
      auth.refresh(signedUp.refreshToken),
      auth.refresh(signedUp.refreshToken),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual(['fulfilled', 'rejected']);
  });

  it('returns 503 readiness when dependencies are down, bounds Prometheus route labels, and validates admin simulate payloads', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const auditRepo = new AuditCommandRepository({
      adminAuditLogs: { create: async () => ({ id: 'a1' }) },
    } as never);
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
    const adminService = new AdminApplicationService(simulator, matchRepo, auditRepo);
    const metrics = new MetricsRegistry();
    const blacklist = new JwtBlacklistStore();
    const auth = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret: TEST_SECRET,
      jwtExpires: '1h',
      refreshTokenDays: 7,
      bcryptRounds: 4,
    });

    await userRepo.createUser({
      name: 'Admin User',
      email: 'admin-hard@test.com',
      passwordHash: await (await import('bcrypt')).hash('StrongPass#123', 4),
      role: 'admin',
    });
    const loginRes = await auth.login({
      email: 'admin-hard@test.com',
      password: 'StrongPass#123',
    });

    const requireAuth = authenticate({ jwtSecret: TEST_SECRET, jwtBlacklist: blacklist });
    const requireAdmin = authorize('admin');

    const v1 = Router();
    v1.use('/admin', createAdminRouter({ adminService, requireAuth, requireAdmin, metrics }));

    const app = createApp({
      metrics,
      extraApiRouter: v1,
      readinessProbe: async () => ({
        databaseConnected: false,
        redisStatus: 'disconnected',
        multiInstanceRequired: true,
      }),
    });

    const livenessRes = await request(app).get('/api/v1/health');
    expect(livenessRes.status).toBe(200);
    expect(livenessRes.body.status).toBe('ok');

    const readyRes = await request(app).get('/api/v1/health/ready');
    expect(readyRes.status).toBe(503);
    expect(readyRes.body.status).toBe('degraded');
    expect(readyRes.body.database).toBe('disconnected');

    const detailsRes = await request(app).get('/api/v1/health?details=true');
    expect(detailsRes.status).toBe(503);

    // Unmatched route must map to bounded label "unmatched", never arbitrary req.path.
    await request(app).get('/api/v1/arbitrary-user-supplied-slug-99999');
    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.text).toContain('route="unmatched"');
    expect(metricsRes.text).not.toContain('arbitrary-user-supplied-slug-99999');

    // Admin simulate must reject invalid action with 400.
    const invalidAdmin = await request(app)
      .post('/api/v1/admin/simulate')
      .set('Authorization', `Bearer ${loginRes.token}`)
      .send({ action: 'drop_database' });
    expect(invalidAdmin.status).toBe(400);
  });

  it('signals WS resync_required beyond replay limit and fails closed on Redis locks when multiInstanceRequired=true', async () => {
    const bridge = new RedisEventBridge(undefined, { multiInstanceRequired: true });
    expect(await bridge.acquireLock('lock:simulator:demo', 1000)).toBe(false);

    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
    await simulator.ensureDemoMatch();

    for (let i = 0; i < 6; i += 1) {
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
    }

    const app = express();
    const server = http.createServer(app);
    const wsHub = new WebSocketHub(matchRepo, matchRepo, matchRepo, { replayLimit: 3 });
    wsHub.attach(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;

    const frames: Array<{ type: string; reason?: string; seq?: number }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
    await new Promise<void>((resolve) => {
      ws.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString()) as {
          type: string;
          reason?: string;
          seq?: number;
        };
        frames.push(parsed);
        if (frames.filter((f) => f.type === 'ball').length >= 3) {
          resolve();
        }
      });
    });

    expect(frames[0]?.type).toBe('resync_required');
    expect(frames[0]?.reason).toBe('replay_window_exceeded');

    ws.close();
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('enforces fail-closed AI moderation option, chat report counting, and admin user muting', async () => {
    const failingAi: IAIProvider = {
      name: 'failing-test-ai',
      generateText: async () => {
        throw new Error('AI outage');
      },
    };
    const closedMod = new ChatModerator(failingAi, 100, undefined, 'closed');
    const closedDecision = await closedMod.moderate('Clean cricket message', true);
    expect(closedDecision).toEqual({ allowed: false, source: 'fallback_closed' });

    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    await matchRepo.ensureDemoMatch();
    const chatRepo = new InMemoryChatRepository(userRepo);
    const bus = new EventBus();
    const blacklist = new JwtBlacklistStore();
    const auth = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret: TEST_SECRET,
      jwtExpires: '1h',
      refreshTokenDays: 7,
      bcryptRounds: 4,
    });

    const fan = await auth.signup({
      name: 'Vocal Fan',
      email: 'fan-mod@test.com',
      password: 'Password@123',
    });
    await userRepo.createUser({
      name: 'Moderator',
      email: 'mod@test.com',
      passwordHash: await (await import('bcrypt')).hash('StrongPass#123', 4),
      role: 'admin',
    });
    const modLogin = await auth.login({ email: 'mod@test.com', password: 'StrongPass#123' });

    const openMod = new ChatModerator(null, 100, undefined, 'open');
    const chatService = new ChatApplicationService(
      matchRepo,
      userRepo,
      chatRepo,
      chatRepo,
      new SlidingWindowRateLimiter(5, 10000),
      openMod,
      bus,
      { chatEnabled: true, aiEnabled: false },
      userRepo,
    );

    const requireAuth = authenticate({ jwtSecret: TEST_SECRET, jwtBlacklist: blacklist });
    const requireAdmin = authorize('admin');

    const v1 = Router();
    v1.use('/chat', createChatRouter(chatService, requireAuth, requireAdmin));
    const app = createApp({ extraApiRouter: v1 });

    const postRes = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ matchId: 'demo', message: 'Great bowling spell!' });
    expect(postRes.status).toBe(201);
    const msgId = postRes.body.message.id as string;

    const reportRes = await request(app)
      .post(`/api/v1/chat/${msgId}/report`)
      .set('Authorization', `Bearer ${fan.token}`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.message.reportedCount).toBe(1);

    const nonAdminModRes = await request(app)
      .post(`/api/v1/chat/${msgId}/moderate`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ moderationStatus: 'REJECTED' });
    expect(nonAdminModRes.status).toBe(403);

    const adminModRes = await request(app)
      .post(`/api/v1/chat/${msgId}/moderate`)
      .set('Authorization', `Bearer ${modLogin.token}`)
      .send({ moderationStatus: 'REJECTED', muteUserMinutes: 30 });
    expect(adminModRes.status).toBe(200);
    expect(adminModRes.body.message.moderationStatus).toBe('REJECTED');

    // Muted user can no longer post in chat.
    const blockedRes = await request(app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ matchId: 'demo', message: 'Can I still post?' });
    expect(blockedRes.status).toBe(403);
  });

  it('issues HttpOnly refresh cookies for browser clients, enforces CSRF header on cookie refresh, and clears cookie on logout', async () => {
    const userRepo = new InMemoryUserRepository();
    const blacklist = new JwtBlacklistStore();
    const auth = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret: TEST_SECRET,
      jwtExpires: '1h',
      refreshTokenDays: 7,
      bcryptRounds: 4,
    });
    const requireAuth = authenticate({ jwtSecret: TEST_SECRET, jwtBlacklist: blacklist });

    const v1 = Router();
    v1.use(
      '/auth',
      createAuthRouter(auth, requireAuth, {
        corsOrigin: 'http://localhost:3000',
        isProduction: false,
        refreshTokenDays: 7,
      }),
    );
    const app = createApp({ extraApiRouter: v1 });

    const signupRes = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Cookie-Auth', '1')
      .send({ name: 'Cookie Fan', email: 'cookie@test.com', password: 'Password@123' });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.refreshToken).toBeUndefined();
    const setCookieHeader = signupRes.headers['set-cookie']?.[0] ?? '';
    expect(setCookieHeader).toContain('lc_refresh_token=');
    expect(setCookieHeader).toContain('HttpOnly');

    const cookiePair = setCookieHeader.split(';')[0];

    // Cookie refresh without X-Requested-With CSRF header must fail with 403.
    const noCsrfRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookiePair)
      .send({});
    expect(noCsrfRes.status).toBe(403);

    // Cookie refresh with valid origin and CSRF header rotates access token & cookie cleanly.
    const validRefreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('X-Cookie-Auth', '1')
      .set('X-Requested-With', 'LiveCricket')
      .set('Cookie', cookiePair)
      .send({});
    expect(validRefreshRes.status).toBe(200);
    expect(typeof validRefreshRes.body.token).toBe('string');
    expect(validRefreshRes.body.refreshToken).toBeUndefined();

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${validRefreshRes.body.token}`)
      .set('Cookie', cookiePair)
      .send({});
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers['set-cookie']?.[0]).toContain('lc_refresh_token=;');
  });

  it('polls an external HTTP scored feed idempotently via ExternalFeedPoller and MatchScheduler', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus);
    const feedService = new FeedIngestionApplicationService(matchRepo, matchRepo, bus, {
      outboxRelay,
    });
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);

    await matchRepo.ensureMatch('ext-1', {
      status: 'LIVE',
      dataSource: 'OFFICIAL_FEED',
      maxOvers: 20,
      maxWickets: 10,
      currentBatsman: 'Virat Kohli',
      nonStriker: 'Rohit Sharma',
      currentBowler: 'Pat Cummins',
    });

    const feedServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          matchId: 'ext-1',
          balls: [
            {
              sourceEventId: 'ext-poll-1',
              sourceTimestamp: '2026-12-26T15:00:01.000Z',
              runsOffBat: 4,
            },
            {
              sourceEventId: 'ext-poll-2',
              sourceTimestamp: '2026-12-26T15:00:05.000Z',
              runsOffBat: 0,
              extraType: 'WIDE',
            },
          ],
        }),
      );
    });
    await new Promise<void>((resolve) => feedServer.listen(0, '127.0.0.1', resolve));
    const port = (feedServer.address() as AddressInfo).port;

    const poller = new ExternalFeedPoller(feedService, {
      feedUrl: `http://127.0.0.1:${port}/feed`,
      matchId: 'ext-1',
      apiKey: 'test-feed-key',
    });
    const scheduler = new MatchScheduler(simulator, 3000, undefined, ['ext-1'], {
      matchCommandRepo: matchRepo,
      simulatorEnabled: false,
      externalFeedPoller: poller,
      feedMatchId: 'ext-1',
    });

    await scheduler.runSingleTick();
    // Second poll with identical feed events is idempotent and must not double-score.
    await scheduler.runSingleTick();

    const updatedMatch = await matchRepo.findById('ext-1');
    expect(updatedMatch?.runs).toBe(5);
    expect(updatedMatch?.ballNumber).toBe(1);
    expect(updatedMatch?.dataSource).toBe('OFFICIAL_FEED');

    await new Promise<void>((resolve) => feedServer.close(() => resolve()));
  });

  it('registers VAPID Web Push subscriptions, sends wicket notifications, and prunes 410 expired endpoints', async () => {
    const pushRepo = new InMemoryPushSubscriptionRepository();
    const sentPayloads: Array<{ endpoint: string; payload: string }> = [];
    const pushChannel = new PushNotificationChannel({
      vapidPublicKey:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
      vapidPrivateKey: 'test-private-key-placeholder',
      repo: pushRepo,
      sender: async (sub, payload) => {
        if (sub.endpoint.includes('expired')) {
          const err = new Error('Gone') as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        sentPayloads.push({ endpoint: sub.endpoint, payload });
      },
    });

    const v1 = Router();
    v1.use('/notifications', createNotificationRouter({ pushRepo, pushChannel }));
    const app = createApp({ extraApiRouter: v1 });

    const keyRes = await request(app).get('/api/v1/notifications/vapid-public-key');
    expect(keyRes.status).toBe(200);
    expect(keyRes.body.enabled).toBe(true);

    await request(app)
      .post('/api/v1/notifications/subscribe')
      .send({
        matchId: 'demo',
        subscription: {
          endpoint: 'https://push.example/valid-1',
          keys: { p256dh: 'key1', auth: 'auth1' },
        },
      })
      .expect(201);

    await request(app)
      .post('/api/v1/notifications/subscribe')
      .send({
        matchId: 'demo',
        subscription: {
          endpoint: 'https://push.example/expired-2',
          keys: { p256dh: 'key2', auth: 'auth2' },
        },
      })
      .expect(201);

    const bus = new EventBus();
    pushChannel.registerEventHandlers(bus);
    await bus.publish('BallCreated', {
      matchId: 'demo',
      matchCycle: 1,
      seq: 77,
      innings: 1,
      over: 3,
      ball: 2,
      runs: 0,
      extras: 0,
      wicket: true,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 34,
      scoreWickets: 2,
      isOverFirstBall: false,
      isOverComplete: false,
      timestamp: new Date().toISOString(),
    });

    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].endpoint).toBe('https://push.example/valid-1');
    expect(JSON.parse(sentPayloads[0].payload).title).toBe('WICKET! · Over 3.2');

    // Expired 410 subscription must have been pruned automatically.
    const remaining = await pushRepo.listByMatch('demo');
    expect(remaining.map((s) => s.endpoint)).toEqual(['https://push.example/valid-1']);
  });
});
