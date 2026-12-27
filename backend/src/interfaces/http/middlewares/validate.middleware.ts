import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError } from '../../../shared/errors/AppError';

/**
 * Express middleware validating req.body against a Zod schema before hitting controllers.
 */
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstMessage = parsed.error.issues[0]?.message ?? 'Validation failed';
      next(new ValidationError(firstMessage, parsed.error.issues));
      return;
    }

    req.body = parsed.data;
    next();
  };
}
