import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import WebSocket from 'ws';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { RedisEventBridge } from '../../src/infrastructure/events/RedisEventBridge';
import { WebSocketNotificationChannel } from '../../src/infrastructure/notification/websocket/WebSocketNotificationChannel';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { WebSocketHub } from '../../src/interfaces/ws/WebSocketHub';

describe('Real Redis Two-Replica Pub/Sub & Lock Integration', () => {
  const redisUrl = process.env.REDIS_URL;
  const requireRedis = process.env.CI === 'true' || process.env.REQUIRE_REDIS_TESTS === 'true';

  it('fans out BallCreated across two backend WebSocket replicas over real Redis and enforces distributed lock exclusivity', async () => {
    if (!redisUrl) {
      if (requireRedis) {
        throw new Error('REDIS_URL is required when CI=true or REQUIRE_REDIS_TESTS=true');
      }
      return;
    }

    const matchRepo = new InMemoryMatchRepository();
    await matchRepo.ensureDemoMatch();

    const bus1 = new EventBus();
    const bus2 = new EventBus();
    const bridge1 = new RedisEventBridge(redisUrl, { multiInstanceRequired: true });
    const bridge2 = new RedisEventBridge(redisUrl, { multiInstanceRequired: true });

    const ok1 = await bridge1.connect(bus1);
    const ok2 = await bridge2.connect(bus2);
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);

    const server1 = http.createServer(express());
    const server2 = http.createServer(express());
    const hub1 = new WebSocketHub(matchRepo, matchRepo, matchRepo);
    const hub2 = new WebSocketHub(matchRepo, matchRepo, matchRepo);
    new WebSocketNotificationChannel(hub1).registerEventHandlers(bus1);
    new WebSocketNotificationChannel(hub2).registerEventHandlers(bus2);
    hub1.attach(server1);
    hub2.attach(server2);

    await new Promise<void>((resolve) => server1.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', resolve));
    const port2 = (server2.address() as AddressInfo).port;

    try {
      const lockKey = `test:lock:cluster:${Date.now()}`;
      const [got1, got2] = await Promise.all([
        bridge1.acquireLock(lockKey, 5000),
        bridge2.acquireLock(lockKey, 5000),
      ]);
      expect(Number(got1) + Number(got2)).toBe(1);

      const wsOnReplica2 = new WebSocket(`ws://127.0.0.1:${port2}/ws?matchId=demo`);
      await new Promise<void>((resolve) => wsOnReplica2.on('open', () => resolve()));

      const received = new Promise<Record<string, unknown>>((resolve) => {
        wsOnReplica2.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
          if (msg.type === 'ball') resolve(msg);
        });
      });

      await bus1.publish('BallCreated', {
        matchId: 'demo',
        matchCycle: 1,
        seq: 888,
        innings: 1,
        over: 0,
        ball: 1,
        runs: 4,
        extras: 0,
        wicket: false,
        batsmanName: 'Virat Kohli',
        bowlerName: 'Pat Cummins',
        scoreRuns: 4,
        scoreWickets: 0,
        isOverFirstBall: true,
        isOverComplete: false,
        timestamp: new Date().toISOString(),
      });

      const relayed = await received;
      expect(relayed.seq).toBe(888);
      expect(relayed.runs).toBe(4);
      wsOnReplica2.close();
    } finally {
      await hub1.close();
      await hub2.close();
      await bridge1.disconnect();
      await bridge2.disconnect();
      await new Promise<void>((resolve) => server1.close(() => resolve()));
      await new Promise<void>((resolve) => server2.close(() => resolve()));
    }
  });
});
