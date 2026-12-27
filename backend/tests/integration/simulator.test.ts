import request from 'supertest';
import { createApp } from '../../src/app';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { MatchScheduler } from '../../src/infrastructure/scheduler/MatchScheduler';
import { createMatchRouter } from '../../src/interfaces/http/routes/v1/match.routes';

describe('Match Simulator & Score Engine (Stage 3 TC-1..TC-4, TC-10, TC-11)', () => {
  it('TC-1..TC-4 & TC-10: auto-creates demo match, stores balls with monotonic seq, serves HTTP reads', async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(repo, repo, bus);

    const emittedSeqs: number[] = [];
    bus.subscribe('BallCreated', (ev) => {
      emittedSeqs.push(ev.seq);
    });

    // TC-1 Auto-creates demo match
    const match = await simulator.ensureDemoMatch();
    expect(match.id).toBe('demo');
    expect(match.status).toBe('LIVE');

    // TC-2..TC-4 Consecutive balls & seq
    await simulator.simulateBall({ forcedOutcome: 1 });
    await simulator.simulateBall({ forcedOutcome: 4 });
    await simulator.simulateBall({ forcedOutcome: 'W' });

    expect(emittedSeqs).toEqual([1, 2, 3]);

    const app = createApp({
      enableHttpLogger: false,
      mountBeforeErrorHandlers: (expressApp) => {
        expressApp.use(
          '/api/v1/matches',
          createMatchRouter({
            matchQueryRepo: repo,
            matchCommandRepo: repo,
            ballQueryRepo: repo,
          }),
        );
      },
    });

    const matchRes = await request(app).get('/api/v1/matches/demo');
    expect(matchRes.status).toBe(200);
    expect(matchRes.body.match).toMatchObject({
      id: 'demo',
      runs: 5,
      wickets: 1,
      overs: '0.3',
    });

    // TC-10 Every generated ball linked to matchId='demo'
    const ballsRes = await request(app).get('/api/v1/matches/demo/balls');
    expect(ballsRes.status).toBe(200);
    expect(ballsRes.body.balls).toHaveLength(3);
    expect(ballsRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);
    expect(ballsRes.body.balls.every((b: { matchId: string }) => b.matchId === 'demo')).toBe(true);
  });

  it('TC-11 & Scheduler separation: sustains 600 ticks across full cycle resets with continuous seq and zero duplicates', async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(repo, repo, bus, {
      maxOvers: 20,
      maxWickets: 10,
    });

    const scheduler = new MatchScheduler(simulator, 100);
    expect(scheduler.isRunning()).toBe(false);

    for (let i = 0; i < 600; i++) {
      await simulator.simulateBall();
    }

    const balls = await repo.getBallsSince('demo', 0, 1000);
    expect(balls).toHaveLength(600);
    for (let i = 0; i < balls.length; i++) {
      expect(balls[i].seq).toBe(i + 1);
    }

    const match = await repo.findById('demo');
    expect(match?.matchCycle).toBeGreaterThanOrEqual(2);
    expect(match?.status).toBe('LIVE');
  });
});
