import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { getLogger } from '../observability/logger';

export interface CommentaryJobData {
  matchId: string;
  seq: number;
  runs: number;
  wicket: boolean;
  over: number;
  ball: number;
}

export type CommentaryProcessor = (job: CommentaryJobData) => Promise<void>;

/**
 * Asynchronous commentary worker queue backed by BullMQ when Redis is configured,
 * or a bounded non-blocking in-process queue for single-node runs and tests.
 */
export class CommentaryQueue {
  private readonly pending: CommentaryJobData[] = [];
  private activeWorkers = 0;
  private bullQueue: Queue<CommentaryJobData> | null = null;
  private bullWorker: Worker<CommentaryJobData> | null = null;
  private closed = false;

  constructor(
    private readonly processor: CommentaryProcessor,
    private readonly options: {
      concurrency?: number;
      redisConnection?: ConnectionOptions | null;
    } = {},
  ) {
    if (options.redisConnection) {
      this.bullQueue = new Queue<CommentaryJobData>('commentary', {
        connection: options.redisConnection,
      });
      this.bullWorker = new Worker<CommentaryJobData>(
        'commentary',
        async (job) => {
          await this.processor(job.data);
        },
        {
          connection: options.redisConnection,
          concurrency: options.concurrency ?? 2,
        },
      );
      this.bullWorker.on('failed', (job, err) => {
        getLogger().warn({ err, seq: job?.data?.seq }, 'BullMQ commentary job failed');
      });
    }
  }

  async enqueue(job: CommentaryJobData): Promise<void> {
    if (this.closed) return;

    if (this.bullQueue) {
      await this.bullQueue.add('generate-commentary', job, {
        removeOnComplete: 100,
        removeOnFail: 100,
      });
      return;
    }

    this.pending.push(job);
    this.scheduleDrain();
  }

  getQueueLength(): number {
    return this.pending.length + this.activeWorkers;
  }

  async drainAndClose(): Promise<void> {
    this.closed = true;
    while (this.pending.length > 0 || this.activeWorkers > 0) {
      await new Promise((r) => setTimeout(r, 20));
    }
    if (this.bullWorker) {
      await this.bullWorker.close();
      this.bullWorker = null;
    }
    if (this.bullQueue) {
      await this.bullQueue.close();
      this.bullQueue = null;
    }
  }

  private scheduleDrain(): void {
    const maxConcurrency = this.options.concurrency ?? 2;
    while (this.activeWorkers < maxConcurrency && this.pending.length > 0) {
      const nextJob = this.pending.shift();
      if (!nextJob) break;

      this.activeWorkers += 1;
      setImmediate(() => {
        void this.processor(nextJob)
          .catch((err) => {
            getLogger().warn({ err, seq: nextJob.seq }, 'In-process commentary job failed');
          })
          .finally(() => {
            this.activeWorkers -= 1;
            if (!this.closed && this.pending.length > 0) {
              this.scheduleDrain();
            }
          });
      });
    }
  }
}
