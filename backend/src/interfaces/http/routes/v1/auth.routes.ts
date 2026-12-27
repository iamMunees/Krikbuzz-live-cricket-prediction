import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthApplicationService } from '../../../../application/services/AuthApplicationService';
import {
  createAuthController,
  type AuthControllerOptions,
} from '../../controllers/auth.controller';
import { validateBody } from '../../middlewares/validate.middleware';
import { loginSchema, refreshSchema, signupSchema } from '../../validators/auth.validator';

/**
 * Creates versioned authentication routes (/signup, /login, /refresh, /logout) with auth rate limiting.
 */
export function createAuthRouter(
  authService: AuthApplicationService,
  requireAuth: RequestHandler,
  options?: { authRateLimitPerMinute?: number } & AuthControllerOptions,
): Router {
  const router = Router();
  const controller = createAuthController(authService, options);

  const authRateLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: options?.authRateLimitPerMinute ?? 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      success: false,
      code: 'ERR_RATE_LIMITED',
      message: 'Too many authentication attempts, please try again shortly.',
    },
  });

  router.post('/signup', authRateLimit, validateBody(signupSchema), controller.signup);
  router.post('/login', authRateLimit, validateBody(loginSchema), controller.login);
  router.post('/refresh', authRateLimit, validateBody(refreshSchema), controller.refresh);
  router.post('/logout', requireAuth, controller.logout);

  return router;
}
