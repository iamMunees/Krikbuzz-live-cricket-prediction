import { Router } from 'express';
import type { IPushSubscriptionRepository } from '../../../../domain/repositories/IPushSubscriptionRepository';
import type { PushNotificationChannel } from '../../../../infrastructure/notification/push/PushNotificationChannel';
import { createNotificationController } from '../../controllers/notification.controller';
import { validateBody } from '../../middlewares/validate.middleware';
import {
  subscribePushSchema,
  unsubscribePushSchema,
} from '../../validators/notification.validator';

export function createNotificationRouter(params: {
  pushRepo: IPushSubscriptionRepository;
  pushChannel: PushNotificationChannel;
}): Router {
  const router = Router();
  const controller = createNotificationController(params);

  router.get('/vapid-public-key', controller.getVapidKey);
  router.post('/subscribe', validateBody(subscribePushSchema), controller.subscribe);
  router.delete('/subscribe', validateBody(unsubscribePushSchema), controller.unsubscribe);

  return router;
}
