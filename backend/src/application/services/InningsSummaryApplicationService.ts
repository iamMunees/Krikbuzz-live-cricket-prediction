import type {
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../domain/repositories/IMatchRepository';
import { buildSummaryContext } from '../../infrastructure/ai/context/SummaryContext';
import { buildInningsSummaryPrompt } from '../../infrastructure/ai/prompts/summary/inningsSummary.prompt';
import type { IAIProvider } from '../../infrastructure/ai/providers/IAIProvider';
import type { EventBus } from '../../infrastructure/events/EventBus';
import { getLogger } from '../../infrastructure/observability/logger';

function parseHighlights(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
}

/**
 * Generates and persists grounded 3-highlight innings summaries on InningsFinished (G2).
 */
export class InningsSummaryApplicationService {
  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly matchCommandRepo: IMatchCommandRepository,
    private readonly aiProvider: IAIProvider,
    private readonly eventBus: EventBus,
    private readonly options: { enabled?: boolean; timeoutMs?: number } = {},
  ) {}

  registerEventHandlers(): void {
    this.eventBus.subscribe('InningsFinished', async (event) => {
      if (this.options.enabled === false) return;
      await this.generateForInnings(event);
    });
  }

  async generateForInnings(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    runs: number;
    wickets: number;
    overs: string;
  }): Promise<{ highlights: string[]; summaryText: string } | null> {
    const logger = getLogger();

    try {
      const [batters, bowlers] = await Promise.all([
        this.matchQueryRepo.getPlayerStats(params.matchId, params.matchCycle, params.innings),
        this.matchQueryRepo.getBowlerStats(params.matchId, params.matchCycle, params.innings),
      ]);

      const scorecardText = buildSummaryContext({
        innings: params.innings,
        runs: params.runs,
        wickets: params.wickets,
        overs: params.overs,
        batters,
        bowlers,
      });

      const fallbackHighlights = [
        `Innings ${params.innings} closed on ${params.runs}/${params.wickets} in ${params.overs} overs.`,
        batters[0]
          ? `Top scorer: ${batters[0].playerName} with ${batters[0].runs} runs (${batters[0].balls} balls).`
          : 'Team batting effort anchored the innings.',
        bowlers[0]
          ? `Top bowler: ${bowlers[0].bowlerName} took ${bowlers[0].wickets} wicket(s) for ${bowlers[0].runsConceded} runs.`
          : 'Disciplined bowling kept scoring in check.',
      ].slice(0, 3);

      let highlights = fallbackHighlights;
      let aiVersion = 'deterministic-fallback';

      try {
        const prompt = buildInningsSummaryPrompt(scorecardText);
        const response = await this.aiProvider.generateText({
          systemPrompt: prompt.systemPrompt,
          userPrompt: prompt.userPrompt,
          timeoutMs: this.options.timeoutMs ?? 5000,
          maxTokens: 180,
          temperature: 0.2,
        });
        const parsed = parseHighlights(response.text);
        if (parsed.length > 0 && response.provider !== 'mock') {
          highlights = parsed;
          aiVersion = `${response.provider}:${response.model}`;
        }
      } catch (err) {
        logger.warn(
          {
            matchId: params.matchId,
            innings: params.innings,
            err: err instanceof Error ? err.message : err,
          },
          'AI innings summary unavailable; storing grounded scorecard fallback',
        );
      }

      const summaryText = highlights.join(' ');
      await this.matchCommandRepo.saveInningsSummary({
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        innings: params.innings,
        highlights,
        summaryText,
        aiVersion,
      });

      await this.eventBus.publish('InningsSummaryGenerated', {
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        innings: params.innings,
        highlights,
        summaryText,
      });

      return { highlights, summaryText };
    } catch (err) {
      logger.error({ err, matchId: params.matchId }, 'Innings summary pipeline failed');
      return null;
    }
  }
}
