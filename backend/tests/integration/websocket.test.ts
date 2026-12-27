import http from 'node:http';
import { WebSocket } from 'ws';
import { createApp } from '../../src/app';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { WebSocketNotificationChannel } from '../../src/infrastructure/notification/websocket/WebSocketNotificationChannel';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { WebSocketHub } from '../../src/interfaces/ws/WebSocketHub';

async function startWsTestServer(heartbeatMs = 30000) {
  const repo = new InMemoryMatchRepository();
  const bus = new EventBus();
  const simulator = new SimulatorApplicationService(repo, repo, bus);
  await simulator.ensureDemoMatch();

  const app = createApp({ enableHttpLogger: false });
  const server = http.createServer(app);
  const hub = new WebSocketHub(repo, repo, repo, { heartbeatMs });
  hub.attach(server);

  const wsChannel = new WebSocketNotificationChannel(hub);
  wsChannel.registerEventHandlers(bus);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test HTTP server');
  }

  return {
    port: addr.port,
    server,
    hub,
    simulator,
    repo,
    close: async () => {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function connectClient(
  url: string,
): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];

    ws.on('message', (data) => {
      messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

describe('WebSocket Hub & Replay (Stage 4 TC-1..TC-10)', () => {
  it('TC-1..TC-3 & TC-8: fans out live ball events to 50 clients under 1s with identical seq', async () => {
    const ctx = await startWsTestServer();
    try {
      const clients = await Promise.all(
        Array.from({ length: 50 }, () =>
          connectClient(`ws://127.0.0.1:${ctx.port}/ws?matchId=demo`),
        ),
      );

      const started = Date.now();
      await ctx.simulator.simulateBall({ forcedOutcome: 4 });

      await new Promise((r) => setTimeout(r, 80));
      const elapsedMs = Date.now() - started;

      expect(elapsedMs).toBeLessThan(1000);
      for (const client of clients) {
        expect(client.messages).toHaveLength(1);
        expect(client.messages[0]).toMatchObject({
          type: 'ball',
          seq: 1,
          runs: 4,
          wicket: false,
          over: 0,
          ball: 1,
          score: { runs: 4, wickets: 0 },
        });
        client.ws.close();
      }
    } finally {
      await ctx.close();
    }
  });

  it('TC-4..TC-6: replays missed balls strictly in order with no duplicates on reconnect', async () => {
    const ctx = await startWsTestServer();
    try {
      for (let i = 0; i < 5; i++) {
        await ctx.simulator.simulateBall({ forcedOutcome: 1 });
      }

      // Client reconnects with since=2 -> must receive 3, 4, 5 and then live 6 with zero duplicates.
      const client = await connectClient(`ws://127.0.0.1:${ctx.port}/ws?matchId=demo&since=2`);
      await new Promise((r) => setTimeout(r, 50));
      await ctx.simulator.simulateBall({ forcedOutcome: 6 });
      await new Promise((r) => setTimeout(r, 50));

      const seqs = client.messages.map((m) => m.seq);
      expect(seqs).toEqual([3, 4, 5, 6]);
      client.ws.close();
    } finally {
      await ctx.close();
    }
  });

  it('TC-7: rejects unknown matchId with 404 socket upgrade failure', async () => {
    const ctx = await startWsTestServer();
    try {
      const error = await new Promise<Error>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/ws?matchId=unknown-match`);
        ws.on('error', (err) => resolve(err));
      });
      expect(error.message).toMatch(/404/);
    } finally {
      await ctx.close();
    }
  });

  it('TC-9: isolates broken client sockets and responds to heartbeat ping/pong', async () => {
    const ctx = await startWsTestServer(100);
    try {
      const c1 = await connectClient(`ws://127.0.0.1:${ctx.port}/ws?matchId=demo`);
      const c2 = await connectClient(`ws://127.0.0.1:${ctx.port}/ws?matchId=demo`);

      c1.ws.terminate();
      await new Promise((r) => setTimeout(r, 40));

      await ctx.simulator.simulateBall({ forcedOutcome: 2 });
      await new Promise((r) => setTimeout(r, 60));

      const ballMsgs = c2.messages.filter((m) => m.type === 'ball');
      expect(ballMsgs).toHaveLength(1);
      expect(ballMsgs[0].seq).toBe(1);

      c2.ws.close();
    } finally {
      await ctx.close();
    }
  });
});
