import { ErrorCodes, type ErrorCode } from './errorCodes';

/**
 * Base operational error carrying HTTP status code and machine-readable error code.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    options?: { isOperational?: boolean; details?: unknown },
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = options?.isOperational ?? true;
    this.details = options?.details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: unknown) {
    super(400, ErrorCodes.ERR_BAD_REQUEST, message, { details });
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(400, ErrorCodes.ERR_VALIDATION, message, { details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(401, ErrorCodes.ERR_UNAUTHORIZED, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(403, ErrorCodes.ERR_FORBIDDEN, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, ErrorCodes.ERR_NOT_FOUND, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource already exists') {
    super(409, ErrorCodes.ERR_CONFLICT, message);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'Payload too large') {
    super(413, ErrorCodes.ERR_PAYLOAD_TOO_LARGE, message);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(message = 'Content rejected by moderation') {
    super(422, ErrorCodes.ERR_UNPROCESSABLE, message);
  }
}

export class LockedError extends AppError {
  constructor(message = 'Prediction window is locked') {
    super(423, ErrorCodes.ERR_LOCKED, message);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests') {
    super(429, ErrorCodes.ERR_RATE_LIMITED, message);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = 'Service temporarily unavailable',
    code: ErrorCode = ErrorCodes.ERR_DATABASE_UNAVAILABLE,
  ) {
    super(503, code, message);
  }
}
