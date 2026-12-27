import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import pino, { type Logger } from 'pino';
import pinoHttp from 'pino-http';
import { getLoggerConfig } from '../../config/logger';

let loggerInstance: Logger | null = null;

function resolveLoggerOptions(): { level: string; serviceName: string } {
  try {
    const cfg = getLoggerConfig();
    return { level: cfg.level, serviceName: cfg.serviceName };
  } catch {
    return {
      level: process.env.LOG_LEVEL ?? 'info',
      serviceName: 'livecricket-backend',
    };
  }
}

/**
 * Returns the shared Pino structured logger instance.
 */
export function getLogger(): Logger {
  if (loggerInstance) {
    return loggerInstance;
  }

  const { level, serviceName } = resolveLoggerOptions();
  loggerInstance = pino({
    level,
    base: { service: serviceName },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.JWT_SECRET',
        '*.DATABASE_URL',
      ],
      censor: '[REDACTED]',
    },
  });

  return loggerInstance;
}

/**
 * Creates HTTP request logging middleware enriched with requestId and status severity.
 */
export function createHttpLogger() {
  return pinoHttp({
    logger: getLogger(),
    genReqId(req: IncomingMessage & { requestId?: string }, res: ServerResponse) {
      const existing = req.requestId ?? req.headers['x-request-id'];
      const id = Array.isArray(existing) ? existing[0] : existing || randomUUID();
      if (!res.headersSent) {
        res.setHeader('X-Request-Id', id);
      }
      return id;
    },
    customLogLevel(_req, res, err) {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    customProps(req) {
      const requestWithId = req as IncomingMessage & { id?: string | number; requestId?: string };
      return {
        requestId: requestWithId.requestId ?? requestWithId.id,
      };
    },
  });
}
