import { getEnv } from './env';

export interface FeatureFlags {
  commentary: boolean;
  chat: boolean;
  ai: boolean;
  notification: boolean;
  pwa: boolean;
}

/**
 * Returns feature flags controlling optional/staged subsystems.
 */
export function getFeatureFlags(): FeatureFlags {
  const env = getEnv();
  return {
    commentary: env.FEATURE_COMMENTARY,
    chat: env.FEATURE_CHAT,
    ai: env.FEATURE_AI,
    notification: env.FEATURE_NOTIFICATION,
    pwa: env.FEATURE_PWA,
  };
}
