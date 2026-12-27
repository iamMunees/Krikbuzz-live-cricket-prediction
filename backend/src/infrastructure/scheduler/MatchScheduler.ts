import type { SimulatorApplicationService } from '../../application/services/SimulatorApplicationService';
import type { IMatchCommandRepository } from '../../domain/repositories/IMatchRepository';
import type { ExternalFeedPoller } from '../feeds/ExternalFeedPoller';
import { getLogger } from '../observability/logger';

export type DistributedLockAcquire = (lockKey: string, ttlMs: number) => Promise<boolean>;

/**
 * Decoupled scheduler driving periodic match ball ticks, external feed polling, and UPCOMING -> LIVE promotions.
 */
export class MatchScheduler {
  private timer: NodeJS.Timeout | null = null;
  private tickInFlight = false;
  private currentTickPromise: Promise<void> | null = null;
  private tickCount = 0;

  constructor(
    private readonly simulatorService: SimulatorApplicationService,
    private readonly intervalMs: number = 3000,
    private readonly acquireLock?: DistributedLockAcquire,
    private readonly matchIds: readonly string[] = ['demo'],
    private readonly options?: {
      matchCommandRepo?: IMatchCommandRepository;
      simulatorEnabled?: boolean;
      externalFeedPoller?: ExternalFeedPoller | null;
      feedMatchId?: string;
    },
  ) {}

  isRunning(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer) return;

    this.timer = setInterval(() => {
      void this.runSingleTick();
    }, this.intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.currentTickPromise) {
      await this.currentTickPromise;
    }
  }

  async runSingleTick(now: Date = new Date()): Promise<void> {
    if (this.tickInFlight) return;
    this.tickInFlight = true;
    this.tickCount += 1;

    const promise = (async () => {
      try {
        if (this.options?.matchCommandRepo?.promoteDueUpcomingMatches) {
          const canPromote = this.acquireLock
            ? await this.acquireLock(
                'lock:scheduler:promote',
                Math.max(2000, this.intervalMs - 200),
              )
            : true;
          if (canPromote) {
            await this.options.matchCommandRepo.promoteDueUpcomingMatches(now);
          }
        }

        if (this.options?.externalFeedPoller) {
          const feedMatchId = this.options.feedMatchId ?? this.matchIds[0] ?? 'demo';
          const canPoll = this.acquireLock
            ? await this.acquireLock(
                `lock:feed:${feedMatchId}`,
                Math.max(2000, this.intervalMs - 200),
              )
            : true;
          if (canPoll) {
            await this.options.externalFeedPoller.pollOnce();
          }
        }

        if (this.options?.simulatorEnabled === false) {
          return;
        }

        const targets = this.matchIds.length > 0 ? this.matchIds : ['demo'];
        for (let idx = 0; idx < targets.length; idx += 1) {
          // Tick primary match every interval; pace secondary configured matches every 2nd tick.
          if (idx > 0 && this.tickCount % 2 !== 0) {
            continue;
          }
          const matchId = targets[idx];
          if (this.acquireLock) {
            const gotLock = await this.acquireLock(
              `lock:simulator:${matchId}`,
              Math.max(2000, this.intervalMs - 200),
            );
            if (!gotLock) continue;
          }
          await this.simulatorService.simulateBall({ matchId });
        }
      } catch (err) {
        getLogger().error({ err }, 'MatchScheduler tick failed');
      } finally {
        this.tickInFlight = false;
        this.currentTickPromise = null;
      }
    })();

    this.currentTickPromise = promise;
    await promise;
  }
}
