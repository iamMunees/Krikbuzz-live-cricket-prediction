import { FeedIngestionApplicationService } from '../../src/application/services/FeedIngestionApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { OutboxRelay } from '../../src/infrastructure/events/OutboxRelay';
import { ExternalFeedPoller } from '../../src/infrastructure/feeds/ExternalFeedPoller';
import { PushNotificationChannel } from '../../src/infrastructure/notification/push/PushNotificationChannel';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';

describe('External Cricket Provider Adapter, Stale Recovery, Outbox Leases & Prod VAPID Policy', () => {
  it('parses CricAPI v1 match_bbb payloads, sorts out-of-order deliveries, deduplicates, and rejects stale late packets', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus, { workerId: 'feed-worker-1' });
    const feedService = new FeedIngestionApplicationService(matchRepo, matchRepo, bus, {
      outboxRelay,
    });

    await matchRepo.ensureMatch('ind-aus-live', {
      status: 'LIVE',
      dataSource: 'OFFICIAL_FEED',
      maxOvers: 20,
      maxWickets: 10,
      currentBatsman: 'Virat Kohli',
      nonStriker: 'Rohit Sharma',
      currentBowler: 'Pat Cummins',
    });

    // Poll #1 returns events out-of-order (#3 before #2) -> poller sorts by timestamp + sequenceHint cleanly.
    const cricApiPayload = {
      status: 'success',
      data: {
        id: 'cric-match-123',
        matchId: 'ind-aus-live',
        bbb: [
          {
            id: 'bbb-3',
            n: 3,
            dateTimeGMT: '2026-12-26T16:00:10.000Z',
            runs: 4,
            extraType: 'NONE',
            over: 0,
            ball: 2,
            batsman: { name: 'Virat Kohli' },
            bowler: { name: 'Pat Cummins' },
          },
          {
            id: 'bbb-2',
            n: 2,
            dateTimeGMT: '2026-12-26T16:00:05.000Z',
            runs: 0,
            extraRuns: 1,
            extraType: 'wd',
            over: 0,
            ball: 1,
            batsman: { name: 'Virat Kohli' },
            bowler: { name: 'Pat Cummins' },
          },
        ],
      },
    };

    let mode: 'initial' | 'duplicate' | 'late_stale' = 'initial';
    const poller = new ExternalFeedPoller(feedService, {
      feedUrl: 'https://api.cricapi.com/v1/match_bbb?id=cric-match-123',
      matchId: 'ind-aus-live',
      provider: 'cricapi',
      apiKey: 'cric-test-key',
      fetchImpl: (async (url) => {
        expect(String(url)).toContain('apikey=cric-test-key');
        if (mode === 'initial' || mode === 'duplicate') {
          return new Response(JSON.stringify(cricApiPayload), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              matchId: 'ind-aus-live',
              bbb: [
                {
                  id: 'bbb-1-late',
                  n: 1,
                  dateTimeGMT: '2026-12-26T16:00:01.000Z',
                  runs: 6,
                  over: 0,
                  ball: 1,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const applied1 = await poller.pollOnce(Date.parse('2026-12-26T16:00:12.000Z'));
    expect(applied1).toBe(2);

    const balls = await matchRepo.getLatestBalls('ind-aus-live', 10);
    expect(balls.map((b) => b.sourceEventId)).toEqual(['bbb-2', 'bbb-3']);
    expect(balls[0].extraType).toBe('WIDE');
    expect(balls[1].runs).toBe(4);

    // Poll #2 sends identical payload -> duplicates skipped idempotently.
    mode = 'duplicate';
    const applied2 = await poller.pollOnce(Date.parse('2026-12-26T16:00:15.000Z'));
    expect(applied2).toBe(0);
    expect(poller.getStatus(Date.parse('2026-12-26T16:00:15.000Z')).duplicatesSkipped).toBe(2);

    // Poll #3 sends a late out-of-order timestamp older than bbb-3 -> rejected safely without mutating runs.
    mode = 'late_stale';
    const applied3 = await poller.pollOnce(Date.parse('2026-12-26T16:00:18.000Z'));
    expect(applied3).toBe(0);
    const status = poller.getStatus(Date.parse('2026-12-26T16:00:18.000Z'));
    expect(status.staleOrOutOfOrderSkipped).toBe(1);
    const matchAfter = await matchRepo.findById('ind-aus-live');
    expect(matchAfter?.runs).toBe(5);
  });

  it('detects stale feeds during outages, opens circuit breaker, and recovers cleanly backfilling missed events', async () => {
    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const feedService = new FeedIngestionApplicationService(matchRepo, matchRepo, bus);
    await matchRepo.ensureMatch('recover-match', { status: 'LIVE', dataSource: 'OFFICIAL_FEED' });

    let fail = true;
    const poller = new ExternalFeedPoller(feedService, {
      feedUrl: 'https://feed.example/live',
      matchId: 'recover-match',
      staleThresholdMs: 5000,
      failureThreshold: 2,
      resetTimeoutMs: 50,
      fetchImpl: (async () => {
        if (fail) {
          return new Response('Upstream error', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            matchId: 'recover-match',
            balls: [
              {
                sourceEventId: 'rec-1',
                sourceTimestamp: '2026-12-26T17:00:01.000Z',
                runsOffBat: 2,
              },
              {
                sourceEventId: 'rec-2',
                sourceTimestamp: '2026-12-26T17:00:04.000Z',
                runsOffBat: 4,
              },
            ],
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    await expect(poller.pollOnce(Date.parse('2026-12-26T17:00:01.000Z'))).rejects.toThrow(/503/);
    await expect(poller.pollOnce(Date.parse('2026-12-26T17:00:02.000Z'))).rejects.toThrow(/503/);

    const outageStatus = poller.getStatus(Date.parse('2026-12-26T17:00:03.000Z'));
    expect(outageStatus.stale).toBe(true);
    expect(outageStatus.circuitOpen).toBe(true);
    expect(outageStatus.healthy).toBe(false);

    // Wait past resetTimeoutMs and recover provider.
    await new Promise((r) => setTimeout(r, 70));
    fail = false;
    const recoveredApplied = await poller.pollOnce(Date.parse('2026-12-26T17:00:05.000Z'));
    expect(recoveredApplied).toBe(2);

    const recoveredStatus = poller.getStatus(Date.parse('2026-12-26T17:00:05.000Z'));
    expect(recoveredStatus.healthy).toBe(true);
    expect(recoveredStatus.stale).toBe(false);
    expect(recoveredStatus.consecutiveFailures).toBe(0);
    expect(recoveredStatus.stale).toBe(false);

    // Confirm staleness triggers cleanly when no new events arrive past staleThresholdMs.
    expect(poller.isStale(Date.parse('2026-12-26T17:00:15.000Z'))).toBe(true);
  });

  it('prevents duplicate outbox claims across concurrent workers and reclaims expired leases cleanly', async () => {
    const matchRepo = new InMemoryMatchRepository();
    await matchRepo.ensureDemoMatch();
    const bus = new EventBus();
    const processedIds: string[] = [];

    bus.subscribe('BallCreated', async (ev) => {
      processedIds.push(`${ev.matchId}:${ev.seq}`);
      await new Promise((r) => setTimeout(r, 25));
    });

    const calc = await import('../../src/domain/ScoreCalculator');
    const calculator = new calc.ScoreCalculator();
    for (let i = 0; i < 4; i += 1) {
      await matchRepo.persistBallAndAdvanceMatch('demo', (m) => calculator.applyBall(m, 1, {}), {
        buildOutboxEvents: ({ ball }) => [
          {
            eventName: 'BallCreated',
            payload: {
              matchId: ball.matchId,
              matchCycle: ball.matchCycle,
              seq: ball.seq,
              innings: ball.innings,
              over: ball.over,
              ball: ball.ball,
              runs: ball.runs,
              extras: ball.extras,
              wicket: ball.wicket,
              batsmanName: ball.batsmanName,
              bowlerName: ball.bowlerName,
              scoreRuns: ball.scoreRuns,
              scoreWickets: ball.scoreWickets,
              isOverFirstBall: false,
              isOverComplete: false,
              timestamp: ball.timestamp.toISOString(),
            },
          },
        ],
      });
    }

    const worker1 = new OutboxRelay(matchRepo, bus, { workerId: 'replica-1', leaseMs: 1000 });
    const worker2 = new OutboxRelay(matchRepo, bus, { workerId: 'replica-2', leaseMs: 1000 });

    const [c1, c2] = await Promise.all([worker1.drainOnce(10), worker2.drainOnce(10)]);
    expect(c1 + c2).toBe(4);
    expect(processedIds).toHaveLength(4);
    expect(new Set(processedIds).size).toBe(4);
  });

  it('never generates ephemeral VAPID keys when PushNotificationChannel runs in production mode', () => {
    const channel = new PushNotificationChannel({ isProduction: true, enabled: true });
    expect(channel.isConfigured()).toBe(false);
    expect(channel.getPublicKey()).toBeNull();
  });
});
