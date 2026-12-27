import type { Request, Response } from 'express';
import type { AdminApplicationService } from '../../../application/services/AdminApplicationService';
import type { CommentaryApplicationService } from '../../../application/services/CommentaryApplicationService';
import type { FeedIngestionApplicationService } from '../../../application/services/FeedIngestionApplicationService';
import type { MetricsRegistry } from '../../../infrastructure/observability/metrics';
import { UnauthorizedError } from '../../../shared/errors/AppError';
import type { WebSocketHub } from '../../ws/WebSocketHub';
import { toBallResponseDto } from '../dtos/BallResponse';
import { toMatchResponseDto } from '../dtos/MatchResponse';

/**
 * Thin HTTP controller for admin simulator overrides, official feed ingestion, and runtime telemetry snapshots.
 */
export function createAdminController(params: {
  adminService: AdminApplicationService;
  feedIngestionService?: FeedIngestionApplicationService;
  wsHub?: WebSocketHub;
  commentaryService?: CommentaryApplicationService;
  metrics?: MetricsRegistry;
}) {
  return {
    simulate: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const body = (req.body ?? {}) as {
        matchId?: string;
        action?: 'step' | 'pause' | 'resume' | 'reset';
        outcome?: 0 | 1 | 2 | 3 | 4 | 6 | 'W';
        maxOvers?: number;
      };

      const result = await params.adminService.controlSimulation({
        adminUserId: req.user.id,
        matchId: body.matchId,
        action: body.action,
        outcome: body.outcome,
        maxOvers: body.maxOvers,
        ipAddress: req.ip,
      });

      res.status(200).json({
        success: true,
        ...result,
        match: result.match ? toMatchResponseDto(result.match) : undefined,
      });
    },

    ingestBall: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      if (!params.feedIngestionService) {
        res.status(501).json({ success: false, message: 'Feed ingestion service not configured' });
        return;
      }

      const result = await params.feedIngestionService.ingestBall(req.body);
      res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        idempotentReplay: Boolean(result.idempotentReplay),
        ball: toBallResponseDto(result.ball),
        match: toMatchResponseDto(result.match),
      });
    },

    getMetricsSnapshot: async (_req: Request, res: Response): Promise<void> => {
      const ws = params.wsHub?.getMetrics();
      const queueLength = params.commentaryService?.getQueueLength() ?? 0;
      params.metrics?.syncRuntimeGauges({ ws, aiQueueLength: queueLength });

      res.status(200).json({
        success: true,
        uptimeSeconds: Math.floor(process.uptime()),
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        ws: ws ?? {
          connectedUsers: 0,
          activeRooms: 0,
          messagesSent: 0,
          lastBroadcastLatencyMs: 0,
          reconnectCount: 0,
        },
        aiQueueLength: queueLength,
      });
    },
  };
}
