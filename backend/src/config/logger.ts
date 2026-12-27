import { getEnv } from './env';

export interface LoggerConfig {
  level: string;
  nodeEnv: string;
  serviceName: string;
}

/**
 * Returns structured logging configuration from validated env.
 */
export function getLoggerConfig(): LoggerConfig {
  const env = getEnv();
  return {
    level: env.LOG_LEVEL,
    nodeEnv: env.NODE_ENV,
    serviceName: 'livecricket-backend',
  };
}
