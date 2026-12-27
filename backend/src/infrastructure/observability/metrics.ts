import type { NextFunction, Request, Response } from 'express';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';
import type { WebSocketMetricsSnapshot } from '../../interfaces/ws/WebSocketHub';

export class MetricsRegistry {
  public readonly registry = new Registry();
  public readonly httpRequestsTotal: Counter;
  public readonly httpRequestDurationSeconds: Histogram;
  public readonly http429Total: Counter;
  public readonly wsConnectedUsers: Gauge;
  public readonly wsActiveRooms: Gauge;
  public readonly wsReconnectsTotal: Counter;
  public readonly aiRequestDurationSeconds: Histogram;
  public readonly aiQueueLength: Gauge;
  public readonly ballBroadcastLatencyMs: Gauge;
  public readonly predictionsTotal: Counter;
  public readonly feedStale: Gauge;
  public readonly feedConsecutiveFailures: Gauge;

  constructor() {
    collectDefaultMetrics({ register: this.registry });

    this.httpRequestsTotal = new Counter({
      name: 'livecricket_http_requests_total',
      help: 'Total HTTP requests served',
      labelNames: ['method', 'route', 'status'],
      registers: [this.registry],
    });

    this.httpRequestDurationSeconds = new Histogram({
      name: 'livecricket_http_request_duration_seconds',
      help: 'HTTP request latency in seconds',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.005, 0.01, 0.05, 0.1, 0.3, 1, 3],
      registers: [this.registry],
    });

    this.http429Total = new Counter({
      name: 'livecricket_http_429_total',
      help: 'Total HTTP 429 rate-limit responses',
      registers: [this.registry],
    });

    this.wsConnectedUsers = new Gauge({
      name: 'livecricket_ws_connected_users',
      help: 'Active WebSocket client connections',
      registers: [this.registry],
    });

    this.wsActiveRooms = new Gauge({
      name: 'livecricket_ws_active_rooms',
      help: 'Active WebSocket match rooms',
      registers: [this.registry],
    });

    this.wsReconnectsTotal = new Counter({
      name: 'livecricket_ws_reconnects_total',
      help: 'Total WebSocket replay reconnects',
      registers: [this.registry],
    });

    this.aiRequestDurationSeconds = new Histogram({
      name: 'livecricket_ai_request_duration_seconds',
      help: 'AI inference latency in seconds',
      labelNames: ['feature'],
      buckets: [0.05, 0.1, 0.3, 0.5, 1, 2, 5],
      registers: [this.registry],
    });

    this.aiQueueLength = new Gauge({
      name: 'livecricket_ai_queue_length',
      help: 'Pending AI commentary jobs in queue',
      registers: [this.registry],
    });

    this.ballBroadcastLatencyMs = new Gauge({
      name: 'livecricket_ball_broadcast_latency_ms',
      help: 'Last WebSocket ball fan-out duration in ms',
      registers: [this.registry],
    });

    this.predictionsTotal = new Counter({
      name: 'livecricket_predictions_total',
      help: 'Total over predictions submitted',
      registers: [this.registry],
    });

    this.feedStale = new Gauge({
      name: 'livecricket_feed_stale',
      help: '1 if configured external cricket feed is stale or in outage, 0 otherwise',
      registers: [this.registry],
    });

    this.feedConsecutiveFailures = new Gauge({
      name: 'livecricket_feed_consecutive_failures',
      help: 'Consecutive polling failures on external cricket feed',
      registers: [this.registry],
    });
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const durationSec = Number(process.hrtime.bigint() - start) / 1e9;
        const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched';
        const status = String(res.statusCode);
        this.httpRequestsTotal.inc({ method: req.method, route, status });
        this.httpRequestDurationSeconds.observe({ method: req.method, route, status }, durationSec);
        if (res.statusCode === 429) {
          this.http429Total.inc();
        }
      });
      next();
    };
  }

  syncRuntimeGauges(params: {
    ws?: WebSocketMetricsSnapshot;
    aiQueueLength?: number;
    feedStale?: boolean;
    feedConsecutiveFailures?: number;
  }): void {
    if (params.ws) {
      this.wsConnectedUsers.set(params.ws.connectedUsers);
      this.wsActiveRooms.set(params.ws.activeRooms);
      this.ballBroadcastLatencyMs.set(params.ws.lastBroadcastLatencyMs);
    }
    if (params.aiQueueLength !== undefined) {
      this.aiQueueLength.set(params.aiQueueLength);
    }
    if (params.feedStale !== undefined) {
      this.feedStale.set(params.feedStale ? 1 : 0);
    }
    if (params.feedConsecutiveFailures !== undefined) {
      this.feedConsecutiveFailures.set(params.feedConsecutiveFailures);
    }
  }
}
