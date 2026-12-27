import type { ErrorCode } from '../errors/errorCodes';

export interface ApiErrorPayload {
  success: false;
  code: ErrorCode;
  message: string;
  requestId?: string;
  details?: unknown;
}

/**
 * Formats a standardized error response payload across all HTTP routes.
 */
export function buildErrorResponse(params: {
  code: ErrorCode;
  message: string;
  requestId?: string;
  details?: unknown;
}): ApiErrorPayload {
  const payload: ApiErrorPayload = {
    success: false,
    code: params.code,
    message: params.message,
  };

  if (params.requestId) {
    payload.requestId = params.requestId;
  }

  if (params.details !== undefined) {
    payload.details = params.details;
  }

  return payload;
}
