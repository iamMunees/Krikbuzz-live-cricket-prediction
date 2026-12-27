import type { NextFunction, Request, Response } from 'express';
import { getLogger } from '../../../infrastructure/observability/logger';
import { AppError } from '../../../shared/errors/AppError';
import { ErrorCodes } from '../../../shared/errors/errorCodes';
import { buildErrorResponse } from '../../../shared/http/apiResponse';

function isJsonSyntaxError(err: unknown): err is SyntaxError & { status?: number } {
  return (
    err instanceof SyntaxError &&
    typeof (err as { status?: unknown }).status === 'number' &&
    (err as { status?: number }).status === 400 &&
    'body' in err
  );
}

/**
 * Global Express error-handling middleware translating errors into consistent HTTP responses.
 */
export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const logger = getLogger();
  const requestId = req.requestId;

  if (err instanceof AppError) {
    const logMethod = err.statusCode >= 500 ? 'error' : 'warn';
    logger[logMethod](
      {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: err.statusCode,
        code: err.code,
      },
      err.message,
    );

    res.status(err.statusCode).json(
      buildErrorResponse({
        code: err.code,
        message: err.message,
        requestId,
        details: err.details,
      }),
    );
    return;
  }

  if (isJsonSyntaxError(err)) {
    logger.warn({ requestId, method: req.method, path: req.originalUrl }, 'Malformed JSON payload');
    res.status(400).json(
      buildErrorResponse({
        code: ErrorCodes.ERR_BAD_REQUEST,
        message: 'Invalid JSON payload',
        requestId,
      }),
    );
    return;
  }

  logger.error(
    { err, requestId, method: req.method, path: req.originalUrl },
    'Unhandled internal server error',
  );

  res.status(500).json(
    buildErrorResponse({
      code: ErrorCodes.ERR_INTERNAL_SERVER,
      message: 'Internal server error',
      requestId,
    }),
  );
}
