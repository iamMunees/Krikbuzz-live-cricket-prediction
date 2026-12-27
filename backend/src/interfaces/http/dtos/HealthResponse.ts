export interface HealthResponse {
  status: 'ok';
}

export interface ExtendedHealthResponse {
  status: 'ok' | 'degraded';
  database: 'connected' | 'disconnected';
  redis: 'connected' | 'disconnected' | 'disabled';
  multiInstanceRequired?: boolean;
  feedHealth?: {
    provider: string;
    healthy: boolean;
    stale: boolean;
    consecutiveFailures: number;
    lastSuccessfulPollAt: string | null;
    lastEventTimestamp: string | null;
  };
  uptime: string;
}

export function isReadinessHealthy(params: {
  databaseConnected: boolean;
  redisStatus: 'connected' | 'disconnected' | 'disabled';
  multiInstanceRequired?: boolean;
}): boolean {
  if (!params.databaseConnected) return false;
  if (params.multiInstanceRequired && params.redisStatus !== 'connected') return false;
  return true;
}

/**
 * Builds the Stage 1 liveness response DTO.
 */
export function toHealthResponse(): HealthResponse {
  return { status: 'ok' };
}

/**
 * Builds the extended readiness DTO with database, Redis, deployment-mode requirement, and uptime state.
 */
export function toExtendedHealthResponse(params: {
  databaseConnected: boolean;
  redisStatus: 'connected' | 'disconnected' | 'disabled';
  multiInstanceRequired?: boolean;
  feedHealth?: ExtendedHealthResponse['feedHealth'];
  uptimeSeconds: number;
}): ExtendedHealthResponse {
  const ready = isReadinessHealthy(params);
  return {
    status: ready ? 'ok' : 'degraded',
    database: params.databaseConnected ? 'connected' : 'disconnected',
    redis: params.redisStatus,
    ...(typeof params.multiInstanceRequired === 'boolean'
      ? { multiInstanceRequired: params.multiInstanceRequired }
      : {}),
    ...(params.feedHealth ? { feedHealth: params.feedHealth } : {}),
    uptime: `${Math.floor(params.uptimeSeconds)}s`,
  };
}
