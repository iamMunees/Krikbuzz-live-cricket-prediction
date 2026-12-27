import { getEnv } from './env';

export interface RedisConfig {
  url: string | undefined;
  enabled: boolean;
}

/**
 * Returns Redis configuration (inactive until later scaling stages).
 */
export function getRedisConfig(): RedisConfig {
  const env = getEnv();
  return {
    url: env.REDIS_URL,
    enabled: Boolean(env.REDIS_URL),
  };
}
