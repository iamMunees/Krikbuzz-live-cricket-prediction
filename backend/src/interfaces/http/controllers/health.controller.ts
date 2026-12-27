import type { Request, Response } from 'express';
import {
  isReadinessHealthy,
  toExtendedHealthResponse,
  toHealthResponse,
  type ExtendedHealthResponse,
} from '../dtos/HealthResponse';

export type ReadinessProbe = () => Promise<{
  databaseConnected: boolean;
  redisStatus: 'connected' | 'disconnected' | 'disabled';
  multiInstanceRequired?: boolean;
  feedHealth?: ExtendedHealthResponse['feedHealth'];
}>;

/**
 * Handles liveness and extended readiness probes cleanly.
 */
export function createHealthController(readinessProbe?: ReadinessProbe) {
  return {
    getHealth: async (req: Request, res: Response): Promise<void> => {
      if (req.query.details === 'true' && readinessProbe) {
        const probe = await readinessProbe();
        const ready = isReadinessHealthy(probe);
        res.status(ready ? 200 : 503).json(
          toExtendedHealthResponse({
            ...probe,
            uptimeSeconds: process.uptime(),
          }),
        );
        return;
      }
      res.status(200).json(toHealthResponse());
    },

    getReadiness: async (_req: Request, res: Response): Promise<void> => {
      const probe = readinessProbe
        ? await readinessProbe()
        : { databaseConnected: false, redisStatus: 'disabled' as const };
      const ready = isReadinessHealthy(probe);
      res.status(ready ? 200 : 503).json(
        toExtendedHealthResponse({
          ...probe,
          uptimeSeconds: process.uptime(),
        }),
      );
    },
  };
}

/**
 * Default Stage 1 health controller export.
 */
export function getHealthController(req: Request, res: Response): void {
  void createHealthController().getHealth(req, res);
}
