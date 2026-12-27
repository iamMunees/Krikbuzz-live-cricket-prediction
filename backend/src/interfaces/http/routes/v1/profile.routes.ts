import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { ProfileApplicationService } from '../../../../application/services/ProfileApplicationService';
import { createProfileController } from '../../controllers/profile.controller';
import { validateBody } from '../../middlewares/validate.middleware';

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  favoriteTeam: z.string().trim().min(2).max(16).nullable().optional(),
  incrementMatchesWatched: z.number().int().min(1).max(10).optional(),
});

export function createProfileRouter(
  profileService: ProfileApplicationService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createProfileController(profileService);

  router.get('/me', requireAuth, controller.getMe);
  router.patch('/me', requireAuth, validateBody(updateProfileSchema), controller.updateMe);

  return router;
}
