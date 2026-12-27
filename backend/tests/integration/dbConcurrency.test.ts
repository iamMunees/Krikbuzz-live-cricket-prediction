import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PredictionEngine } from '../../src/domain/PredictionEngine';
import { ScoreCalculator } from '../../src/domain/ScoreCalculator';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { OutboxRelay } from '../../src/infrastructure/events/OutboxRelay';
import { MatchCommandRepository } from '../../src/infrastructure/repositories/MatchCommandRepository';
import { MatchQueryRepository } from '../../src/infrastructure/repositories/MatchQueryRepository';
import { PredictionCommandRepository } from '../../src/infrastructure/repositories/PredictionRepository';
import { PushSubscriptionRepository } from '../../src/infrastructure/repositories/PushSubscriptionRepository';
import { LockedError } from '../../src/shared/errors/AppError';

const TEST_MATCH_RACE = '__test_db_race__';
const TEST_MATCH_A = '__test_db_seq_a__';
const TEST_MATCH_B = '__test_db_seq_b__';
const TEST_USER_EMAIL = '__test_db_concurrency__@livecricket.local';

describe('PostgreSQL Real Transactional Concurrency & Push Repo Integration', () => {
  let pool: Pool | null = null;
  let prisma: PrismaClient | null = null;
  let dbAvailable = false;

  beforeAll(async () => {
    const requireDb = process.env.CI === 'true' || process.env.REQUIRE_DB_TESTS === 'true';
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      if (requireDb) {
        throw new Error('DATABASE_URL is required when CI=true or REQUIRE_DB_TESTS=true');
      }
      return;
    }

    try {
      pool = new Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 3000 });
      await pool.query('SELECT 1');
      const adapter = new PrismaPg(pool);
      prisma = new PrismaClient({ adapter });
      dbAvailable = true;
    } catch (err) {
      dbAvailable = false;
      if (pool) {
        await pool.end().catch(() => undefined);
        pool = null;
      }
      if (requireDb) {
        throw new Error(
          `PostgreSQL must be reachable when CI=true or REQUIRE_DB_TESTS=true: ${
            err instanceof Error ? err.message : String(err)
          }`,
          { cause: err },
        );
      }
    }
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.matches
        .deleteMany({ where: { id: { in: [TEST_MATCH_RACE, TEST_MATCH_A, TEST_MATCH_B] } } })
        .catch(() => undefined);
      await prisma.users.deleteMany({ where: { email: TEST_USER_EMAIL } }).catch(() => undefined);
      await prisma.pushSubscriptions
        .deleteMany({ where: { matchId: TEST_MATCH_RACE } })
        .catch(() => undefined);
      await prisma.outboxEvents
        .deleteMany({ where: { payload: { path: ['matchId'], equals: TEST_MATCH_RACE } } })
        .catch(() => undefined);
      await prisma.$disconnect().catch(() => undefined);
    }
    if (pool) {
      await pool.end().catch(() => undefined);
    }
  });

  it('enforces PostgreSQL FOR UPDATE atomic Ball-1 lock, unique cross-match seq, outbox idempotency, and push subscriptions', async () => {
    if (!dbAvailable || !prisma) {
      return;
    }

    const matchCmd = new MatchCommandRepository(prisma);
    const matchQuery = new MatchQueryRepository(prisma);
    const predCmd = new PredictionCommandRepository(prisma);
    const pushRepo = new PushSubscriptionRepository(prisma);
    const calc = new ScoreCalculator();
    const engine = new PredictionEngine();

    await prisma.matches.deleteMany({
      where: { id: { in: [TEST_MATCH_RACE, TEST_MATCH_A, TEST_MATCH_B] } },
    });

    const user = await prisma.users.upsert({
      where: { email: TEST_USER_EMAIL },
      update: {},
      create: {
        name: 'DB Concurrency Tester',
        email: TEST_USER_EMAIL,
        passwordHash: '$2b$04$placeholderhashplaceholderhashplaceholderhash123456',
        role: 'fan',
      },
    });

    await matchCmd.ensureMatch(TEST_MATCH_RACE, { status: 'LIVE', maxOvers: 5, maxWickets: 10 });
    await matchCmd.ensureMatch(TEST_MATCH_A, { status: 'LIVE', maxOvers: 5, maxWickets: 10 });
    await matchCmd.ensureMatch(TEST_MATCH_B, { status: 'LIVE', maxOvers: 5, maxWickets: 10 });

    // 1. Race Ball 1 FOR UPDATE commit concurrently against createPredictionIfOpen for over 0.
    const [ballRes, predRes] = await Promise.allSettled([
      matchCmd.persistBallAndAdvanceMatch(
        TEST_MATCH_RACE,
        (locked) => calc.applyBall(locked, 1, {}),
        {
          buildOutboxEvents: ({ ball }) => [
            {
              eventName: 'BallCreated',
              payload: { matchId: ball.matchId, seq: ball.seq },
            },
          ],
        },
      ),
      predCmd.createPredictionIfOpen(
        {
          userId: user.id,
          matchId: TEST_MATCH_RACE,
          overNumber: 0,
          bucket: '6-10',
        },
        (lockedMatch) => engine.isOverOpenForPrediction(lockedMatch, 0),
      ),
    ]);

    expect(ballRes.status).toBe('fulfilled');

    const storedPreds = await prisma.predictions.findMany({
      where: { matchId: TEST_MATCH_RACE, userId: user.id },
    });
    if (predRes.status === 'rejected') {
      // Prediction entered lock after Ball 1 committed -> cleanly rejected with LockedError.
      expect(predRes.reason).toBeInstanceOf(LockedError);
      expect(storedPreds).toHaveLength(0);
    } else {
      // Prediction entered lock before Ball 1 committed -> Ball 1 transaction locked it atomically.
      expect(storedPreds).toHaveLength(1);
      expect(storedPreds[0].status).toBe('LOCKED');
    }

    // 2. Concurrent multi-match ball commits must receive strictly distinct sequence numbers via PostgreSQL sequence.
    const [aRes, bRes] = await Promise.all([
      matchCmd.persistBallAndAdvanceMatch(TEST_MATCH_A, (locked) => calc.applyBall(locked, 4, {})),
      matchCmd.persistBallAndAdvanceMatch(TEST_MATCH_B, (locked) => calc.applyBall(locked, 6, {})),
    ]);
    expect(aRes.ball.seq).not.toBe(bRes.ball.seq);

    // 3. Complete over 1 atomically and verify scoreOverAtomically prevents double scoring.
    await predCmd.createPredictionIfOpen(
      { userId: user.id, matchId: TEST_MATCH_RACE, overNumber: 1, bucket: '6-10' },
      (locked) => engine.isOverOpenForPrediction(locked, 1),
    );
    const scoredFirst = await predCmd.scoreOverAtomically({
      matchId: TEST_MATCH_RACE,
      matchCycle: 1,
      innings: 1,
      overNumber: 1,
      overRuns: 8,
      scoreFn: () => ({ points: 10, isCorrect: true }),
    });
    const scoredSecond = await predCmd.scoreOverAtomically({
      matchId: TEST_MATCH_RACE,
      matchCycle: 1,
      innings: 1,
      overNumber: 1,
      overRuns: 8,
      scoreFn: () => ({ points: 10, isCorrect: true }),
    });
    expect(scoredFirst).toBe(1);
    expect(scoredSecond).toBe(0);

    const lbRow = await prisma.leaderboard.findUnique({
      where: {
        matchId_matchCycle_userId: {
          matchId: TEST_MATCH_RACE,
          matchCycle: 1,
          userId: user.id,
        },
      },
    });
    expect(lbRow?.totalPoints).toBe(10);

    // 4. Verify PushSubscriptions PostgreSQL repository CRUD cleanly.
    const sub = await pushRepo.upsertSubscription({
      userId: user.id,
      matchId: TEST_MATCH_RACE,
      endpoint: 'https://push.example/test-db-sub',
      p256dh: 'p256dh-db-key',
      auth: 'auth-db-key',
    });
    expect(sub.endpoint).toBe('https://push.example/test-db-sub');
    const subs = await pushRepo.listByMatch(TEST_MATCH_RACE);
    expect(subs.map((s) => s.endpoint)).toContain('https://push.example/test-db-sub');
    await pushRepo.deleteByEndpoint('https://push.example/test-db-sub');
    expect(await pushRepo.listByMatch(TEST_MATCH_RACE)).toHaveLength(0);

    // 5. Verify PostgreSQL FOR UPDATE SKIP LOCKED atomic outbox claiming across two concurrent replicas.
    const outboxBus = new EventBus();
    const seenSeqs: number[] = [];
    outboxBus.subscribe('BallCreated', async (ev) => {
      seenSeqs.push(ev.seq);
      await new Promise((r) => setTimeout(r, 20));
    });
    const relayA = new OutboxRelay(matchCmd, outboxBus, {
      workerId: 'pg-replica-a',
      leaseMs: 10000,
    });
    const relayB = new OutboxRelay(matchCmd, outboxBus, {
      workerId: 'pg-replica-b',
      leaseMs: 10000,
    });

    await prisma.outboxEvents.createMany({
      data: [
        { eventName: 'BallCreated', payload: { matchId: TEST_MATCH_RACE, seq: 9001 } },
        { eventName: 'BallCreated', payload: { matchId: TEST_MATCH_RACE, seq: 9002 } },
        { eventName: 'BallCreated', payload: { matchId: TEST_MATCH_RACE, seq: 9003 } },
      ],
    });
    const [countA, countB] = await Promise.all([relayA.drainOnce(50), relayB.drainOnce(50)]);
    expect(countA + countB).toBeGreaterThanOrEqual(3);
    expect(seenSeqs.filter((s) => s >= 9001 && s <= 9003).sort()).toEqual([9001, 9002, 9003]);

    // Sanity check MatchQueryRepository read on isolated match.
    const finalMatch = await matchQuery.findById(TEST_MATCH_RACE);
    expect(finalMatch?.ballNumber).toBe(1);
  });
});
