import type { Server } from 'node:http';
import { createApp } from './app';
import { checkDatabaseConnection, disconnectDatabase, getPrismaClient } from './config/database';
import { loadEnv } from './config/env';
import { buildApplicationContainer, type AppContainer } from './container';
import { getLogger } from './infrastructure/observability/logger';

let activeServer: Server | null = null;
let activeContainer: AppContainer | null = null;
let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  const logger = getLogger();
  logger.info({ signal }, 'Graceful shutdown initiated');

  if (activeContainer) {
    await activeContainer.matchScheduler.stop();
    activeContainer.maintenanceSchedulers.retry.stop();
    activeContainer.maintenanceSchedulers.cleanup.stop();
    activeContainer.maintenanceSchedulers.cache.stop();
    await activeContainer.wsHub.close();
    await activeContainer.commentaryService.shutdown();
    await activeContainer.redisBridge.disconnect();
  }

  if (activeServer) {
    await new Promise<void>((resolve) => {
      activeServer?.close(() => resolve());
    });
    activeServer = null;
  }

  await disconnectDatabase();
  logger.info('Shutdown complete');
  process.exit(0);
}

/**
 * Validates env, wires full Clean Architecture container, starts HTTP + WebSocket, and connects DB/Redis.
 */
export async function startServer(): Promise<Server> {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid environment configuration';
    console.error(`Startup Error: ${message}`);
    process.exit(1);
  }

  const logger = getLogger();
  const prisma = getPrismaClient();
  const container = buildApplicationContainer(prisma, env);
  activeContainer = container;

  const app = createApp({
    enableSecurityMiddleware: true,
    corsOrigin: env.CORS_ORIGIN,
    metrics: container.metrics,
    extraApiRouter: container.v1Router,
    readinessProbe: async () => {
      const db = await checkDatabaseConnection();
      const feedStatus = container.externalFeedPoller?.getStatus();
      return {
        databaseConnected: db.connected,
        redisStatus: container.redisBridge.getHealthStatus(),
        multiInstanceRequired: env.MULTI_INSTANCE,
        ...(feedStatus
          ? {
              feedHealth: {
                provider: feedStatus.provider,
                healthy: feedStatus.healthy,
                stale: feedStatus.stale,
                consecutiveFailures: feedStatus.consecutiveFailures,
                lastSuccessfulPollAt: feedStatus.lastSuccessfulPollAt,
                lastEventTimestamp: feedStatus.lastEventTimestamp,
              },
            }
          : {}),
      };
    },
    mountBeforeErrorHandlers: (expressApp) => {
      container.mountCompatibilityRoutes(expressApp);
    },
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(env.PORT, () => {
      logger.info({ port: env.PORT, env: env.NODE_ENV }, `Server running on port ${env.PORT}`);
      resolve(s);
    });
    s.on('error', (err) => {
      logger.error({ err }, 'HTTP server failed to start');
      reject(err);
    });
  });

  activeServer = server;
  container.wsHub.attach(server);

  const dbHealth = await checkDatabaseConnection();
  await container.redisBridge.connect(container.eventBus);

  if (dbHealth.connected) {
    await container.simulatorService.ensureConfiguredMatches().catch((err) => {
      logger.warn({ err }, 'Unable to ensure initial configured matches');
    });
    await container.outboxRelay.drainOnce().catch((err) => {
      logger.warn({ err }, 'Initial outbox drain failed');
    });
    container.matchScheduler.start();
    container.maintenanceSchedulers.retry.start();
    container.maintenanceSchedulers.cleanup.start();
    container.maintenanceSchedulers.cache.start();
  }

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled promise rejection');
  });

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}
