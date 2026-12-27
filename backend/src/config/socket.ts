import { getEnv } from './env';

export interface SocketConfig {
  path: string;
  heartbeatMs: number;
}

/**
 * Returns WebSocket gateway configuration (inactive in Stage 1).
 */
export function getSocketConfig(): SocketConfig {
  const env = getEnv();
  return {
    path: '/ws',
    heartbeatMs: env.WS_HEARTBEAT_MS,
  };
}
