import { getLogger } from '../observability/logger';

/**
 * Periodic maintenance scheduler base for retry, cleanup, and cache-refresh tasks.
 */
abstract class PeriodicTaskScheduler {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    protected readonly name: string,
    protected readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.execute().catch((err) => {
        getLogger().warn({ err, scheduler: this.name }, 'Background scheduler task failed');
      });
    }, this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  protected abstract execute(): Promise<void>;
}

export class RetryScheduler extends PeriodicTaskScheduler {
  constructor(
    private readonly task: () => Promise<void>,
    intervalMs = 60000,
  ) {
    super('RetryScheduler', intervalMs);
  }
  protected async execute(): Promise<void> {
    await this.task();
  }
}

export class CleanupScheduler extends PeriodicTaskScheduler {
  constructor(
    private readonly task: () => Promise<void>,
    intervalMs = 300000,
  ) {
    super('CleanupScheduler', intervalMs);
  }
  protected async execute(): Promise<void> {
    await this.task();
  }
}

export class CacheScheduler extends PeriodicTaskScheduler {
  constructor(
    private readonly task: () => Promise<void>,
    intervalMs = 30000,
  ) {
    super('CacheScheduler', intervalMs);
  }
  protected async execute(): Promise<void> {
    await this.task();
  }
}
