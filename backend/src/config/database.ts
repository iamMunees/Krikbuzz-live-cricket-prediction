import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { getLogger } from '../infrastructure/observability/logger';
import { getEnv } from './env';

let pgPool: Pool | null = null;
let prismaClient: PrismaClient | null = null;

export interface DatabaseHealth {
  connected: boolean;
  error?: string;
}

/**
 * Returns the lazily initialized PostgreSQL connection pool and PrismaClient.
 */
export function getPrismaClient(): PrismaClient {
  if (prismaClient) {
    return prismaClient;
  }

  const env = getEnv();
  const logger = getLogger();

  pgPool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  });

  // Prevent unhandled pool errors from crashing the server when PostgreSQL goes down.
  pgPool.on('error', (err) => {
    logger.error({ err }, 'Connection Error: PostgreSQL pool failure');
  });

  const adapter = new PrismaPg(pgPool);
  prismaClient = new PrismaClient({ adapter });

  return prismaClient;
}

/**
 * Verifies PostgreSQL connectivity safely without throwing an unhandled crash on failure.
 */
export async function checkDatabaseConnection(): Promise<DatabaseHealth> {
  const logger = getLogger();

  try {
    const client = getPrismaClient();
    await client.$queryRawUnsafe('SELECT 1');
    logger.info('Connected to PostgreSQL');
    return { connected: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown database error';
    logger.error({ err }, 'Connection Error: failed to connect to PostgreSQL');
    return { connected: false, error: message };
  }
}

/**
 * Gracefully disconnects Prisma and drains the PostgreSQL pool.
 */
export async function disconnectDatabase(): Promise<void> {
  const logger = getLogger();

  try {
    if (prismaClient) {
      await prismaClient.$disconnect();
      prismaClient = null;
    }
    if (pgPool) {
      await pgPool.end();
      pgPool = null;
    }
  } catch (err) {
    logger.warn({ err }, 'Error while closing database connections');
  }
}
