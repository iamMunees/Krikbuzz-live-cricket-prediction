import { Router, type RequestHandler } from 'express';
import type { PredictionApplicationService } from '../../../../application/services/PredictionApplicationService';
import { createPredictionController } from '../../controllers/prediction.controller';
import { validateBody } from '../../middlewares/validate.middleware';
import { createPredictionSchema } from '../../validators/prediction.validator';

export function createPredictionRouter(
  predictionService: PredictionApplicationService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createPredictionController(predictionService);

  router.post('/', requireAuth, validateBody(createPredictionSchema), controller.submitPrediction);
  router.get('/me', requireAuth, controller.listMyPredictions);
  router.get('/distribution', controller.getDistribution);

  return router;
}

export function createLeaderboardRouter(predictionService: PredictionApplicationService): Router {
  const router = Router();
  const controller = createPredictionController(predictionService);

  router.get('/', controller.getLeaderboard);

  return router;
}
