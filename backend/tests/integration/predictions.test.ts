import express from 'express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { PredictionApplicationService } from '../../src/application/services/PredictionApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryPredictionRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryPredictionRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { authenticate } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createAuthRouter } from '../../src/interfaces/http/routes/v1/auth.routes';
import {
  createLeaderboardRouter,
  createPredictionRouter,
} from '../../src/interfaces/http/routes/v1/prediction.routes';

const JWT_SECRET = 'test-prediction-secret';

async function setupPredictionTest() {
  const userRepo = new InMemoryUserRepository();
  const matchRepo = new InMemoryMatchRepository();
  const predRepo = new InMemoryPredictionRepository(userRepo);
  const bus = new EventBus();
  const blacklist = new JwtBlacklistStore();

  matchRepo.setFirstBallLockHook((params) => {
    void predRepo.lockOpenPredictions(params);
  });

  const authService = new AuthApplicationService(userRepo, userRepo, blacklist, {
    jwtSecret: JWT_SECRET,
    jwtExpires: '1h',
    refreshTokenDays: 7,
    bcryptRounds: 4,
  });

  const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
  await simulator.ensureDemoMatch();

  const predictionService = new PredictionApplicationService(
    matchRepo,
    predRepo,
    predRepo,
    predRepo,
    predRepo,
    bus,
  );
  predictionService.registerEventHandlers();

  const requireAuth = authenticate({ jwtSecret: JWT_SECRET, jwtBlacklist: blacklist });
  const router = express.Router();
  router.use('/auth', createAuthRouter(authService, requireAuth));
  router.use('/predictions', createPredictionRouter(predictionService, requireAuth));
  router.use('/leaderboard', createLeaderboardRouter(predictionService));

  const app = createApp({ enableHttpLogger: false, extraApiRouter: router });

  const u1 = await authService.signup({
    name: 'Alice',
    email: 'alice@test.com',
    password: 'Password@123',
  });
  const u2 = await authService.signup({
    name: 'Bob',
    email: 'bob@test.com',
    password: 'Password@123',
  });

  return { app, simulator, bus, predRepo, u1Token: u1.token, u2Token: u2.token };
}

describe('Predictions & Leaderboard (Stage 5 TC-1..TC-10)', () => {
  it('TC-1..TC-4 & TC-10: handles valid prediction, locked over 423, duplicate 409, invalid bucket 400, and concurrency', async () => {
    const { app, simulator, u1Token, u2Token } = await setupPredictionTest();

    // Advance match to 0.5 (5 balls bowled in over 0). Over 1 is open.
    for (let i = 0; i < 5; i++) {
      await simulator.simulateBall({ forcedOutcome: 1 });
    }

    // TC-4 Invalid bucket -> 400
    const badBucket = await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '20-25' });
    expect(badBucket.status).toBe(400);

    // TC-1 Predict over 1 while at 0.5 -> 201 Created
    const okRes = await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '6-10' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.prediction.status).toBe('OPEN');

    // TC-3 Duplicate predict -> 409 Conflict
    const dupRes = await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '0-5' });
    expect(dupRes.status).toBe(409);

    // TC-10 Concurrent submission by same user -> exactly one 201, one 409
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/predictions')
        .set('Authorization', `Bearer ${u2Token}`)
        .send({ matchId: 'demo', overNumber: 1, bucket: '11+' }),
      request(app)
        .post('/api/v1/predictions')
        .set('Authorization', `Bearer ${u2Token}`)
        .send({ matchId: 'demo', overNumber: 1, bucket: '0-5' }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([201, 409]);

    // Finish over 0 (ball 0.6) then bowl first ball of over 1 (1.1) -> over 1 locks!
    await simulator.simulateBall({ forcedOutcome: 0 });
    await simulator.simulateBall({ forcedOutcome: 2 });

    // TC-2 Attempt prediction at 1.1 for over 1 -> 423 Locked
    const lockedRes = await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '0-5' });
    expect(lockedRes.status).toBe(423);
  });

  it('TC-8 & Leaderboard WS broadcast: auto-scores over on completion and updates leaderboard', async () => {
    const { app, simulator, bus, u1Token, u2Token } = await setupPredictionTest();

    const wsPayloads: unknown[] = [];
    bus.subscribe('LeaderboardUpdated', (ev) => {
      wsPayloads.push(ev);
    });

    // Advance to 0.6 (over 1 is about to start)
    for (let i = 0; i < 6; i++) {
      await simulator.simulateBall({ forcedOutcome: 0 });
    }

    // Alice predicts 6-10, Bob predicts 11+ for over 1
    await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '6-10' });
    await request(app)
      .post('/api/v1/predictions')
      .set('Authorization', `Bearer ${u2Token}`)
      .send({ matchId: 'demo', overNumber: 1, bucket: '11+' });

    const distRes = await request(app).get(
      '/api/v1/predictions/distribution?matchId=demo&overNumber=1',
    );
    expect(distRes.status).toBe(200);
    expect(distRes.body).toMatchObject({
      overNumber: 1,
      total: 2,
      percentages: { '0-5': 0, '6-10': 50, '11+': 50 },
    });

    // Bowl over 1 totaling 8 runs (4 + 2 + 2 + 0 + 0 + 0 = 8 -> bucket '6-10')
    await simulator.simulateBall({ forcedOutcome: 4 });
    await simulator.simulateBall({ forcedOutcome: 2 });
    await simulator.simulateBall({ forcedOutcome: 2 });
    await simulator.simulateBall({ forcedOutcome: 0 });
    await simulator.simulateBall({ forcedOutcome: 0 });
    await simulator.simulateBall({ forcedOutcome: 0 });

    const lbRes = await request(app).get('/api/v1/leaderboard?matchId=demo');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toHaveLength(2);
    expect(lbRes.body.leaderboard[0]).toMatchObject({
      rank: 1,
      userName: 'Alice',
      totalPoints: 10,
      correctPredictions: 1,
    });
    expect(lbRes.body.leaderboard[1]).toMatchObject({
      rank: 2,
      userName: 'Bob',
      totalPoints: 3,
      correctPredictions: 0,
    });
    expect(wsPayloads).toHaveLength(1);
  });
});
