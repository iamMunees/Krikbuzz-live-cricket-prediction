import type {
  IBallQueryRepository,
  IMatchQueryRepository,
} from '../../domain/repositories/IMatchRepository';
import { AskContextBuilder } from '../../infrastructure/ai/context/AskContext';
import { buildAskMatchPrompt } from '../../infrastructure/ai/prompts/ask/askMatch.prompt';
import type { IAIProvider } from '../../infrastructure/ai/providers/IAIProvider';
import type { EventBus } from '../../infrastructure/events/EventBus';
import { getLogger } from '../../infrastructure/observability/logger';
import { ErrorCodes } from '../../shared/errors/errorCodes';
import { NotFoundError, ServiceUnavailableError } from '../../shared/errors/AppError';

export interface AskMatchResult {
  answer: string;
  cached: boolean;
  provider?: string;
  model?: string;
  latencyMs: number;
}

const REFUSAL_ANSWER = "I don't have enough match data.";

/**
 * Grounded Q&A service answering strictly from read-only DB stats with 10s cache and safe refusals.
 */
export class AskMatchApplicationService {
  private readonly contextBuilder: AskContextBuilder;
  private readonly cache = new Map<string, { answer: string; expiresAt: number }>();

  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly aiProvider: IAIProvider,
    private readonly eventBus: EventBus,
    private readonly options: {
      timeoutMs?: number;
      cacheTtlMs?: number;
      ballQueryRepo?: IBallQueryRepository;
    } = {},
  ) {
    this.contextBuilder = new AskContextBuilder(matchQueryRepo, options.ballQueryRepo);
  }

  registerEventHandlers(): void {
    this.eventBus.subscribeFanout('BallCreated', () => {
      this.cache.clear();
    });
    this.eventBus.subscribeFanout('MatchRestarted', () => {
      this.cache.clear();
    });
  }

  async ask(matchId: string, rawQuestion: string): Promise<AskMatchResult> {
    const startedAt = Date.now();
    const logger = getLogger();
    const question = rawQuestion.trim();

    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Match ${matchId} not found`);
    }

    const cacheKey = `${matchId}:${question.toLowerCase()}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        answer: cached.answer,
        cached: true,
        latencyMs: Date.now() - startedAt,
      };
    }

    const ctx = await this.contextBuilder.build(matchId, question);
    if (!ctx.hasData) {
      this.storeCache(cacheKey, REFUSAL_ANSWER);
      logger.info({ matchId, question, intent: ctx.intent }, 'Ask Match grounded refusal');
      return {
        answer: REFUSAL_ANSWER,
        cached: false,
        latencyMs: Date.now() - startedAt,
      };
    }

    const prompt = buildAskMatchPrompt({ question, contextText: ctx.contextText });

    try {
      const response = await this.aiProvider.generateText({
        systemPrompt: prompt.systemPrompt,
        userPrompt: prompt.userPrompt,
        timeoutMs: this.options.timeoutMs ?? 5000,
        maxTokens: 120,
        temperature: 0.1,
      });

      const finalAnswer =
        response.provider === 'mock' && ctx.deterministicFact
          ? ctx.deterministicFact
          : response.text;

      this.storeCache(cacheKey, finalAnswer);

      logger.info(
        {
          matchId,
          question,
          intent: ctx.intent,
          provider: response.provider,
          model: response.model,
          latency: response.latencyMs,
        },
        'Ask Match answered',
      );

      return {
        answer: finalAnswer,
        cached: false,
        provider: response.provider,
        model: response.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      logger.error(
        { matchId, question, err: err instanceof Error ? err.message : err },
        'Ask Match AI provider failure',
      );
      throw new ServiceUnavailableError(
        'AI assistant is temporarily unavailable',
        ErrorCodes.ERR_AI_UNAVAILABLE,
      );
    }
  }

  private storeCache(key: string, answer: string): void {
    const ttl = this.options.cacheTtlMs ?? 10000;
    this.cache.set(key, { answer, expiresAt: Date.now() + ttl });
  }
}
