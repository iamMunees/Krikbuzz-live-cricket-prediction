import { getEnv } from './env';

export interface AiConfig {
  provider: string;
  timeoutMs: number;
}

/**
 * Returns AI provider configuration (inactive in Stage 1).
 */
export function getAiConfig(): AiConfig {
  const env = getEnv();
  return {
    provider: env.AI_PROVIDER,
    timeoutMs: env.AI_TIMEOUT_MS,
  };
}
