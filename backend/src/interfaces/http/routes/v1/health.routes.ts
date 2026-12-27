import { Router } from 'express';
import { createHealthController, type ReadinessProbe } from '../../controllers/health.controller';

export function createHealthRouter(readinessProbe?: ReadinessProbe): Router {
  const router = Router();
  const controller = createHealthController(readinessProbe);

  router.get('/', controller.getHealth);
  router.get('/ready', controller.getReadiness);

  return router;
}

export const healthRouter = createHealthRouter();
