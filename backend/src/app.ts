import compression from 'compression';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { createHttpLogger } from './infrastructure/observability/logger';
import type { MetricsRegistry } from './infrastructure/observability/metrics';
import type { ReadinessProbe } from './interfaces/http/controllers/health.controller';
import { openApiSpec } from './interfaces/http/docs/openApiSpec';
import { errorHandlerMiddleware } from './interfaces/http/middlewares/errorHandler.middleware';
import { notFoundMiddleware } from './interfaces/http/middlewares/notFound.middleware';
import { requestIdMiddleware } from './interfaces/http/middlewares/requestId.middleware';
import { createHealthRouter } from './interfaces/http/routes/v1/health.routes';

export interface CreateAppOptions {
  enableHttpLogger?: boolean;
  enableSecurityMiddleware?: boolean;
  corsOrigin?: string;
  metrics?: MetricsRegistry;
  readinessProbe?: ReadinessProbe;
  mountBeforeErrorHandlers?: (app: Express) => void;
  extraApiRouter?: Router;
}

/**
 * Creates the configured Express application with security headers, Swagger docs, Prometheus metrics, and error handling.
 */
export function createApp(options?: CreateAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestIdMiddleware);

  if (options?.enableSecurityMiddleware) {
    app.use(helmet());
    app.use(
      cors({
        origin:
          options.corsOrigin === '*' || !options.corsOrigin ? true : options.corsOrigin.split(','),
        credentials: true,
      }),
    );
    app.use(compression());
    app.use(
      '/api',
      rateLimit({
        windowMs: 60 * 1000,
        limit: 300,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
      }),
    );
  }

  if (options?.enableHttpLogger ?? true) {
    app.use(createHttpLogger());
  }

  if (options?.metrics) {
    app.use(options.metrics.middleware());
    app.get('/metrics', async (_req, res) => {
      res.setHeader('Content-Type', options.metrics!.registry.contentType);
      res.status(200).send(await options.metrics!.registry.metrics());
    });
  }

  app.use(express.json({ limit: '100kb' }));

  const healthRouter = createHealthRouter(options?.readinessProbe);
  app.use('/api/v1/health', healthRouter);
  app.use('/api/health', healthRouter);
  app.get('/health', (_req, res, next) => {
    void (async () => {
      if (options?.readinessProbe) {
        const probe = await options.readinessProbe();
        const ready =
          probe.databaseConnected &&
          (!probe.multiInstanceRequired || probe.redisStatus === 'connected');
        res.status(ready ? 200 : 503).json({
          status: ready ? 'ok' : 'degraded',
          database: probe.databaseConnected ? 'connected' : 'disconnected',
          redis: probe.redisStatus,
          ...(typeof probe.multiInstanceRequired === 'boolean'
            ? { multiInstanceRequired: probe.multiInstanceRequired }
            : {}),
          uptime: `${Math.floor(process.uptime())}s`,
        });
        return;
      }
      res.status(200).json({ status: 'ok', uptime: `${Math.floor(process.uptime())}s` });
    })().catch(next);
  });

  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  if (options?.extraApiRouter) {
    app.use('/api/v1', options.extraApiRouter);
  }

  if (options?.mountBeforeErrorHandlers) {
    options.mountBeforeErrorHandlers(app);
  }

  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);

  return app;
}
