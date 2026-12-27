import { Router, type RequestHandler } from 'express';
import type { ChatApplicationService } from '../../../../application/services/ChatApplicationService';
import { createChatController } from '../../controllers/chat.controller';
import { validateBody } from '../../middlewares/validate.middleware';
import {
  banUserSchema,
  createChatSchema,
  moderateChatSchema,
} from '../../validators/chat.validator';

export function createChatRouter(
  chatService: ChatApplicationService,
  requireAuth: RequestHandler,
  requireAdmin?: RequestHandler,
): Router {
  const router = Router();
  const controller = createChatController(chatService);

  router.get('/', controller.getMessages);
  router.post('/', requireAuth, validateBody(createChatSchema), controller.postMessage);
  router.post('/:id/report', requireAuth, controller.reportMessage);

  if (requireAdmin) {
    router.get('/moderation', requireAuth, requireAdmin, controller.getModerationDashboard);
    router.post(
      '/users/:userId/ban',
      requireAuth,
      requireAdmin,
      validateBody(banUserSchema),
      controller.banUser,
    );
    router.post(
      '/:id/moderate',
      requireAuth,
      requireAdmin,
      validateBody(moderateChatSchema),
      controller.moderateMessage,
    );
  } else {
    router.get('/moderation', requireAuth, controller.getModerationDashboard);
    router.post('/users/:userId/ban', requireAuth, validateBody(banUserSchema), controller.banUser);
    router.post(
      '/:id/moderate',
      requireAuth,
      validateBody(moderateChatSchema),
      controller.moderateMessage,
    );
  }

  return router;
}
