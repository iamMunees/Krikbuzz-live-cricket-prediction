import { getEnv } from './env';

export interface SchedulerConfig {
  ballIntervalMs: number;
  maxOvers: number;
  maxWickets: number;
}

/**
 * Returns simulator scheduler configuration (inactive in Stage 1).
 */
export function getSchedulerConfig(): SchedulerConfig {
  const env = getEnv();
  return {
    ballIntervalMs: env.BALL_INTERVAL_MS,
    maxOvers: env.MATCH_MAX_OVERS,
    maxWickets: env.MATCH_MAX_WICKETS,
  };
}
