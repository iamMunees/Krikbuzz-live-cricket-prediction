import type { NextFunction, Request, Response } from 'express';
import { PayloadTooLargeError, ValidationError } from '../../../shared/errors/AppError';

/**
 * Validates Ask Match question length strictly (empty -> 400, >500 chars -> 413).
 */
export function validateAskBody(req: Request, _res: Response, next: NextFunction): void {
  const raw = (req.body as { question?: unknown } | undefined)?.question;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    next(new ValidationError('Question is required'));
    return;
  }

  const trimmed = raw.trim();
  if (trimmed.length > 500) {
    next(new PayloadTooLargeError('Question exceeds maximum length of 500 characters'));
    return;
  }

  req.body = { question: trimmed };
  next();
}
