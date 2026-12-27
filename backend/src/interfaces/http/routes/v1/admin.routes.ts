import { Router, type RequestHandler } from 'express';
import type { AdminApplicationService } from '../../../../application/services/AdminApplicationService';
import type { CommentaryApplicationService } from '../../../../application/services/CommentaryApplicationService';
import type { FeedIngestionApplicationService } from '../../../../application/services/FeedIngestionApplicationService';
import type { MetricsRegistry } from '../../../../infrastructure/observability/metrics';
import type { WebSocketHub } from '../../../ws/WebSocketHub';
import { createAdminController } from '../../controllers/admin.controller';
import { validateBody } from '../../middlewares/validate.middleware';
import { adminSimulateSchema, ingestBallSchema } from '../../validators/admin.validator';

export function createAdminRouter(params: {
  adminService: AdminApplicationService;
  feedIngestionService?: FeedIngestionApplicationService;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  wsHub?: WebSocketHub;
  commentaryService?: CommentaryApplicationService;
  metrics?: MetricsRegistry;
}): Router {
  const router = Router();
  const controller = createAdminController(params);

  router.post(
    '/simulate',
    params.requireAuth,
    params.requireAdmin,
    validateBody(adminSimulateSchema),
    controller.simulate,
  );
  router.post(
    '/ingest',
    params.requireAuth,
    params.requireAdmin,
    validateBody(ingestBallSchema),
    controller.ingestBall,
  );
  router.get('/metrics', params.requireAuth, params.requireAdmin, controller.getMetricsSnapshot);

  return router;
}
