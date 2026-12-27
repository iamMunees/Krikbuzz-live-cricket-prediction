import type { ConnectionOptions } from 'bullmq';
import { CommentaryGenerator } from '../../domain/CommentaryGenerator';
import type { IBallCommandRepository } from '../../domain/repositories/IMatchRepository';
import { buildCommentaryContext } from '../../infrastructure/ai/context/CommentaryContext';
import { buildCommentaryPrompt } from '../../infrastructure/ai/prompts/commentary/ballCommentary.prompt';
import { buildFallbackBallCommentary } from '../../infrastructure/ai/prompts/cricket/deterministicFallback';
import type { IAIProvider } from '../../infrastructure/ai/providers/IAIProvider';
import type { EventBus } from '../../infrastructure/events/EventBus';
import { getLogger } from '../../infrastructure/observability/logger';
import {
  CommentaryQueue,
  type CommentaryJobData,
} from '../../infrastructure/queues/CommentaryQueue';

export interface CommentaryServiceOptions {
  enabled?: boolean;
  timeoutMs?: number;
  mode?: 'every_ball' | 'key_events';
  redisConnection?: ConnectionOptions | null;
}

/**
 * Generates concise asynchronous ball commentary via BullMQ (when Redis configured) or in-process queue.
 */
export class CommentaryApplicationService {
  private readonly generator = new CommentaryGenerator();
  private readonly queue: CommentaryQueue;

  constructor(
    private readonly ballCommandRepo: IBallCommandRepository,
    private readonly aiProvider: IAIProvider,
    private readonly eventBus: EventBus,
    private readonly options: CommentaryServiceOptions = {},
  ) {
    this.queue = new CommentaryQueue(
      async (job) => {
        await this.processJob(job);
      },
      { concurrency: 2, redisConnection: options.redisConnection },
    );
  }

  registerEventHandlers(): void {
    this.eventBus.subscribe('BallCreated', async (event) => {
      if (this.options.enabled === false) return;
      if (
        this.options.mode === 'key_events' &&
        !event.wicket &&
        event.runs !== 4 &&
        event.runs !== 6
      ) {
        return;
      }

      await this.queue.enqueue({
        matchId: event.matchId,
        seq: event.seq,
        runs: event.runs,
        wicket: event.wicket,
        over: event.over,
        ball: event.ball,
      });
    });
  }

  getQueueLength(): number {
    return this.queue.getQueueLength();
  }

  async shutdown(): Promise<void> {
    await this.queue.drainAndClose();
  }

  async processJob(job: CommentaryJobData): Promise<string | null> {
    const logger = getLogger();
    const ctx = buildCommentaryContext(job);
    const prompt = buildCommentaryPrompt(ctx);

    try {
      const response = await this.aiProvider.generateText({
        systemPrompt: prompt.systemPrompt,
        userPrompt: prompt.userPrompt,
        timeoutMs: this.options.timeoutMs ?? 5000,
        maxTokens: 60,
        temperature: 0.4,
      });

      const rawText =
        response.provider === 'mock' ? buildFallbackBallCommentary(ctx) : response.text;
      const commentary = this.generator.enforceSingleLine(rawText, 19);
      if (!commentary) return null;

      await this.ballCommandRepo.updateCommentary(
        job.seq,
        commentary,
        `${response.provider}:${response.model}`,
      );

      await this.eventBus.publish('CommentaryGenerated', {
        matchId: job.matchId,
        seq: job.seq,
        text: commentary,
      });

      logger.info(
        {
          matchId: job.matchId,
          seq: job.seq,
          provider: response.provider,
          latency: response.latencyMs,
        },
        'Generated ball commentary',
      );
      return commentary;
    } catch (err) {
      // Skip commentary gracefully on AI failure or timeout so the simulator keeps running (TC-3, TC-4).
      logger.warn(
        { matchId: job.matchId, seq: job.seq, err: err instanceof Error ? err.message : err },
        'Skipped AI commentary due to provider timeout or failure',
      );
      return null;
    }
  }
}
