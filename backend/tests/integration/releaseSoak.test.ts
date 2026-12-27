import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import WebSocket from 'ws';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { OutboxRelay } from '../../src/infrastructure/events/OutboxRelay';
import { WebSocketNotificationChannel } from '../../src/infrastructure/notification/websocket/WebSocketNotificationChannel';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { WebSocketHub } from '../../src/interfaces/ws/WebSocketHub';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

describe('Production Soak & Feed-to-Client 50-Client WebSocket Latency Gate', () => {
  it('delivers 15 consecutive feed/simulator deliveries to 50 simultaneous clients under 1s feed-to-client latency plus mid-soak replay', async () => {
    const CLIENT_COUNT = 50;
    const BALL_ROUNDS = 15;

    const matchRepo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const outboxRelay = new OutboxRelay(matchRepo, bus);
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus, { outboxRelay });
    await simulator.ensureDemoMatch();

    const server = http.createServer(express());
    const wsHub = new WebSocketHub(matchRepo, matchRepo, matchRepo);
    new WebSocketNotificationChannel(wsHub).registerEventHandlers(bus);
    wsHub.attach(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;

    const feedTriggerTimes = new Map<number, number>();
    const clientDeliveries = Array.from({ length: CLIENT_COUNT }, () => new Map<number, number>());
    const clients: WebSocket[] = [];

    try {
      await Promise.all(
        Array.from({ length: CLIENT_COUNT }, (_, idx) => {
          return new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
            clients.push(ws);
            ws.on('open', () => resolve());
            ws.on('error', reject);
            ws.on('message', (raw) => {
              const rxAt = Date.now();
              const msg = JSON.parse(raw.toString()) as { type?: string; seq?: number };
              if (msg.type === 'ball' && typeof msg.seq === 'number') {
                clientDeliveries[idx].set(msg.seq, rxAt);
              }
            });
          });
        }),
      );

      for (let round = 0; round < BALL_ROUNDS; round += 1) {
        const triggerAt = Date.now();
        const res = await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 1 });
        expect(res).not.toBeNull();
        feedTriggerTimes.set(res!.ball.seq, triggerAt);
        await new Promise((r) => setTimeout(r, 25));
      }

      // Wait briefly until all 50 clients have received every single seq.
      await new Promise<void>((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('50-client soak timeout')), 5000);
        const timer = setInterval(() => {
          const allDone = clientDeliveries.every((m) => m.size === BALL_ROUNDS);
          if (allDone) {
            clearTimeout(deadline);
            clearInterval(timer);
            resolve();
          }
        }, 15);
      });

      const allFeedToClientLatencies: number[] = [];
      for (const [seq, triggerMs] of feedTriggerTimes.entries()) {
        const rxList = clientDeliveries.map((m) => m.get(seq)!);
        const spreadMs = Math.max(...rxList) - Math.min(...rxList);
        expect(spreadMs).toBeLessThan(1000);
        for (const rxMs of rxList) {
          allFeedToClientLatencies.push(Math.max(0, rxMs - triggerMs));
        }
      }

      allFeedToClientLatencies.sort((a, b) => a - b);
      const maxFeedToClient = allFeedToClientLatencies[allFeedToClientLatencies.length - 1];
      const p95FeedToClient = percentile(allFeedToClientLatencies, 95);
      expect(p95FeedToClient).toBeLessThan(1000);
      expect(maxFeedToClient).toBeLessThan(1000);

      // Disconnect 5 clients, emit 2 more balls, reconnect with ?since=10, and assert gapless replay.
      for (let i = 0; i < 5; i += 1) {
        clients[i].close();
      }
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 4 });
      await simulator.simulateBall({ matchId: 'demo', forcedOutcome: 6 });

      const replayed = await new Promise<number[]>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=10`);
        const got: number[] = [];
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error(`Replay timeout; got ${JSON.stringify(got)}`));
        }, 3000);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type?: string; seq?: number };
          if (msg.type === 'ball' && typeof msg.seq === 'number') {
            got.push(msg.seq);
            if (got.length >= 7) {
              clearTimeout(timer);
              ws.close();
              resolve(got);
            }
          }
        });
      });
      expect(replayed).toEqual([11, 12, 13, 14, 15, 16, 17]);
    } finally {
      for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      }
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
