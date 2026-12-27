import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { URL } from 'node:url';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { BallEntity } from '../../domain/entities/Match';
import type {
  IBallQueryRepository,
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../domain/repositories/IMatchRepository';
import { getLogger } from '../../infrastructure/observability/logger';

export interface BallWsMessage {
  type: 'ball';
  seq: number;
  runs: number;
  wicket: boolean;
  over: number;
  ball: number;
  score: {
    runs: number;
    wickets: number;
  };
  innings?: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  dismissalType?: string | null;
  dataSource?: string;
  batsmanName?: string | null;
  bowlerName?: string | null;
  timestamp?: string;
}

export interface WebSocketMetricsSnapshot {
  connectedUsers: number;
  activeRooms: number;
  messagesSent: number;
  lastBroadcastLatencyMs: number;
  reconnectCount: number;
}

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  state: 'REPLAYING' | 'LIVE';
  lastSentSeq: number;
  replayBuffer: BallWsMessage[];
  awaitingPong: boolean;
}

export interface WebSocketHubOptions {
  path?: string;
  heartbeatMs?: number;
  allowedOrigin?: string;
  jwtSecret?: string;
  maxConnections?: number;
  maxBufferedBytes?: number;
  replayLimit?: number;
}

function toBallWsMessage(ball: {
  seq: number;
  runs: number;
  wicket: boolean;
  over: number;
  ball: number;
  scoreRuns: number;
  scoreWickets: number;
  innings?: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  dismissalType?: string | null;
  dataSource?: string;
  batsmanName?: string | null;
  bowlerName?: string | null;
  timestamp?: Date | string;
}): BallWsMessage {
  return {
    type: 'ball',
    seq: ball.seq,
    runs: ball.runs,
    wicket: ball.wicket,
    over: ball.over,
    ball: ball.ball,
    score: {
      runs: ball.scoreRuns,
      wickets: ball.scoreWickets,
    },
    innings: ball.innings,
    ...(ball.extraType ? { extraType: ball.extraType } : {}),
    ...(typeof ball.isLegalDelivery === 'boolean' ? { isLegalDelivery: ball.isLegalDelivery } : {}),
    ...(ball.dismissalType !== undefined ? { dismissalType: ball.dismissalType } : {}),
    ...(ball.dataSource ? { dataSource: ball.dataSource } : {}),
    batsmanName: ball.batsmanName,
    bowlerName: ball.bowlerName,
    timestamp: ball.timestamp instanceof Date ? ball.timestamp.toISOString() : ball.timestamp,
  };
}

/**
 * WebSocket gateway supporting room isolation, gapless sequence replay, heartbeat, and metrics.
 */
export class WebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientSession>>();
  private readonly sessions = new Map<WebSocket, ClientSession>();
  private readonly path: string;
  private readonly heartbeatMs: number;
  private readonly allowedOrigin: string;
  private readonly jwtSecret?: string;
  private readonly maxConnections: number;
  private readonly maxBufferedBytes: number;
  private readonly replayLimit: number;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private upgradeHandler: ((req: IncomingMessage, socket: Duplex, head: Buffer) => void) | null =
    null;

  private messagesSent = 0;
  private lastBroadcastLatencyMs = 0;
  private reconnectCount = 0;

  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly matchCommandRepo: IMatchCommandRepository,
    private readonly ballQueryRepo: IBallQueryRepository,
    options: WebSocketHubOptions = {},
  ) {
    this.path = options.path ?? '/ws';
    this.heartbeatMs = options.heartbeatMs ?? 30000;
    this.allowedOrigin = options.allowedOrigin ?? '*';
    this.jwtSecret = options.jwtSecret;
    this.maxConnections = options.maxConnections ?? 2000;
    this.maxBufferedBytes = options.maxBufferedBytes ?? 262144;
    this.replayLimit = options.replayLimit ?? 500;
    this.wss = new WebSocketServer({ noServer: true });
  }

  attach(server: HttpServer): void {
    this.upgradeHandler = (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    };
    server.on('upgrade', this.upgradeHandler);
    this.startHeartbeat();
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const session of this.sessions.values()) {
      try {
        session.ws.close(1001, 'Server shutting down');
      } catch {
        session.ws.terminate();
      }
    }
    this.sessions.clear();
    this.rooms.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }

  getMetrics(): WebSocketMetricsSnapshot {
    return {
      connectedUsers: this.sessions.size,
      activeRooms: this.rooms.size,
      messagesSent: this.messagesSent,
      lastBroadcastLatencyMs: this.lastBroadcastLatencyMs,
      reconnectCount: this.reconnectCount,
    };
  }

  broadcastBall(matchId: string, ball: Parameters<typeof toBallWsMessage>[0]): void {
    const startedAt = Date.now();
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const payload = toBallWsMessage(ball);
    for (const session of [...room]) {
      if (session.state === 'REPLAYING') {
        if (session.replayBuffer.length >= this.replayLimit) {
          this.evictSlowClient(session, 'Replay buffer limit exceeded');
          continue;
        }
        session.replayBuffer.push(payload);
        continue;
      }
      if (payload.seq <= session.lastSentSeq) {
        continue;
      }
      if (this.safeSend(session.ws, payload)) {
        session.lastSentSeq = payload.seq;
      }
    }

    this.lastBroadcastLatencyMs = Date.now() - startedAt;
  }

  broadcastRoomEvent(matchId: string, payload: Record<string, unknown>): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const session of [...room]) {
      this.safeSend(session.ws, payload);
    }
  }

  private async handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const logger = getLogger();
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');

    if (parsedUrl.pathname !== this.path) {
      this.rejectUpgrade(socket, 404, 'Not Found');
      return;
    }

    if (this.sessions.size >= this.maxConnections) {
      this.rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    if (this.allowedOrigin !== '*' && req.headers.origin) {
      const allowedList = this.allowedOrigin.split(',').map((o) => o.trim());
      if (!allowedList.includes(req.headers.origin)) {
        this.rejectUpgrade(socket, 403, 'Origin Forbidden');
        return;
      }
    }

    const tokenParam = parsedUrl.searchParams.get('token');
    if (tokenParam && this.jwtSecret) {
      try {
        jwt.verify(tokenParam, this.jwtSecret);
      } catch {
        this.rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }
    }

    const matchId = (parsedUrl.searchParams.get('matchId') ?? 'demo').trim();
    if (!matchId) {
      this.rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    try {
      let match = await this.matchQueryRepo.findById(matchId);
      if (!match && matchId === 'demo') {
        match = await this.matchCommandRepo.ensureDemoMatch();
      }
      if (!match) {
        this.rejectUpgrade(socket, 404, 'Match Not Found');
        return;
      }
    } catch (err) {
      logger.error({ err, matchId }, 'WebSocket upgrade match lookup failed');
      this.rejectUpgrade(socket, 500, 'Internal Server Error');
      return;
    }

    const sinceRaw = parsedUrl.searchParams.get('since');
    const sinceSeq =
      sinceRaw !== null && !Number.isNaN(Number(sinceRaw)) ? Math.max(0, Number(sinceRaw)) : null;

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.onConnection(ws, matchId, sinceSeq);
    });
  }

  private async onConnection(
    ws: WebSocket,
    matchId: string,
    sinceSeq: number | null,
  ): Promise<void> {
    const logger = getLogger();

    if (sinceSeq !== null && sinceSeq > 0) {
      this.reconnectCount += 1;
    }

    const session: ClientSession = {
      ws,
      matchId,
      state: 'REPLAYING',
      lastSentSeq: sinceSeq ?? 0,
      replayBuffer: [],
      awaitingPong: false,
    };

    this.sessions.set(ws, session);
    const room = this.rooms.get(matchId) ?? new Set<ClientSession>();
    room.add(session);
    this.rooms.set(matchId, room);

    ws.on('message', (data) => {
      this.handleClientMessage(session, data);
    });

    ws.on('pong', () => {
      session.awaitingPong = false;
    });

    ws.on('close', () => {
      this.removeSession(session);
    });

    ws.on('error', (err) => {
      logger.warn({ err, matchId }, 'WebSocket client error');
      this.removeSession(session);
    });

    try {
      let missedBalls: BallEntity[] = [];
      let replayWindowExceeded = false;
      if (sinceSeq !== null) {
        const fetched = await this.ballQueryRepo.getBallsSince(
          matchId,
          sinceSeq,
          this.replayLimit + 1,
        );
        if (fetched.length > this.replayLimit) {
          replayWindowExceeded = true;
          missedBalls = fetched.slice(-this.replayLimit);
        } else {
          missedBalls = fetched;
        }
      }

      if (ws.readyState !== WebSocket.OPEN) return;

      if (replayWindowExceeded) {
        this.safeSend(ws, {
          type: 'resync_required',
          reason: 'replay_window_exceeded',
          matchId,
          sinceSeq,
          latestSeq: missedBalls[missedBalls.length - 1]?.seq ?? sinceSeq,
        });
      }

      for (const ball of missedBalls) {
        if (ball.seq <= session.lastSentSeq) continue;
        const msg = toBallWsMessage(ball);
        if (this.safeSend(ws, msg)) {
          session.lastSentSeq = ball.seq;
        }
      }

      // Flush any live balls buffered while the replay DB query was running.
      session.replayBuffer.sort((a, b) => a.seq - b.seq);
      for (const buffered of session.replayBuffer) {
        if (buffered.seq <= session.lastSentSeq) continue;
        if (this.safeSend(ws, buffered)) {
          session.lastSentSeq = buffered.seq;
        }
      }
      session.replayBuffer = [];
      session.state = 'LIVE';
    } catch (err) {
      logger.error({ err, matchId }, 'WebSocket replay failed');
      session.state = 'LIVE';
    }
  }

  private handleClientMessage(session: ClientSession, raw: RawData): void {
    try {
      const text = raw.toString();
      const parsed = JSON.parse(text) as { type?: string };
      if (parsed.type === 'pong') {
        session.awaitingPong = false;
      } else if (parsed.type === 'ping') {
        this.safeSend(session.ws, { type: 'pong' });
      }
    } catch {
      // Ignore malformed client frames gracefully.
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;

    this.heartbeatTimer = setInterval(() => {
      for (const session of this.sessions.values()) {
        if (session.awaitingPong) {
          session.ws.terminate();
          this.removeSession(session);
          continue;
        }
        session.awaitingPong = true;
        this.safeSend(session.ws, { type: 'ping' });
      }
    }, this.heartbeatMs);
    this.heartbeatTimer.unref();
  }

  private removeSession(session: ClientSession): void {
    this.sessions.delete(session.ws);
    const room = this.rooms.get(session.matchId);
    if (room) {
      room.delete(session);
      if (room.size === 0) {
        this.rooms.delete(session.matchId);
      }
    }
  }

  private evictSlowClient(session: ClientSession, reason: string): void {
    try {
      session.ws.close(1013, reason);
    } catch {
      session.ws.terminate();
    }
    this.removeSession(session);
  }

  private safeSend(ws: WebSocket, payload: unknown): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (typeof ws.bufferedAmount === 'number' && ws.bufferedAmount > this.maxBufferedBytes) {
      const session = this.sessions.get(ws);
      if (session) {
        this.evictSlowClient(session, 'Slow consumer backpressure limit exceeded');
      } else {
        ws.terminate();
      }
      return false;
    }
    try {
      ws.send(JSON.stringify(payload));
      this.messagesSent += 1;
      return true;
    } catch {
      return false;
    }
  }

  private rejectUpgrade(socket: Duplex, status: number, reason: string): void {
    try {
      socket.write(
        `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n\r\n`,
      );
    } catch {
      // Ignore write failures on closed sockets.
    } finally {
      socket.destroy();
    }
  }
}
