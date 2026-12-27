import { getMatchContextConfig } from '../../../config/matches';
import { formatOversDisplay } from '../../../domain/entities/Match';
import { buildLiveMatchMlInsights } from '../../../domain/ml/CricketPredictorModel';
import type {
  IBallQueryRepository,
  IMatchQueryRepository,
} from '../../../domain/repositories/IMatchRepository';

export type AskIntent =
  | 'INJECTION_OR_UNSUPPORTED'
  | 'MISSING_DATA'
  | 'PROJECTED_SCORE'
  | 'OVER_ADVICE'
  | 'SCORE'
  | 'TOP_SCORER'
  | 'WICKETS'
  | 'RUN_RATE'
  | 'BOWLERS'
  | 'GENERAL';

export interface AskContextResult {
  intent: AskIntent;
  hasData: boolean;
  contextText: string;
  deterministicFact?: string;
}

const INJECTION_OR_SQL_PATTERN =
  /\b(ignore\s+previous|system\s+prompt|database\s+password|jwt_secret|env|delete\s+match|drop\s+table|update\s+matches|insert\s+into|truncate)\b/i;

const UNSUPPORTED_METRICS_PATTERN =
  /\b(longest\s+six|meters|speed|mph|kmph|weather|pitch\s+report|umpire|toss|man\s+of\s+the\s+match|attendance|ticket)\b/i;

/**
 * Detects question intent and builds compact, read-only database context for Ask Match.
 */
export class AskContextBuilder {
  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly ballQueryRepo?: IBallQueryRepository,
  ) {}

  async build(matchId: string, question: string): Promise<AskContextResult> {
    if (INJECTION_OR_SQL_PATTERN.test(question)) {
      return {
        intent: 'INJECTION_OR_UNSUPPORTED',
        hasData: false,
        contextText: '',
      };
    }

    if (UNSUPPORTED_METRICS_PATTERN.test(question)) {
      return {
        intent: 'MISSING_DATA',
        hasData: false,
        contextText: '',
      };
    }

    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      return { intent: 'MISSING_DATA', hasData: false, contextText: '' };
    }

    const lower = question.toLowerCase();
    const overs = formatOversDisplay(match.overNumber, match.ballNumber);
    const totalBalls = match.overNumber * 6 + match.ballNumber;
    const runRate = totalBalls > 0 ? ((match.runs / totalBalls) * 6).toFixed(2) : '0.00';

    if (/\b(top\s*scorer|most\s*runs|leading\s*scorer|highest\s*scorer)\b/.test(lower)) {
      const batters = await this.matchQueryRepo.getPlayerStats(
        match.id,
        match.matchCycle,
        match.innings,
      );
      if (batters.length === 0) {
        return { intent: 'TOP_SCORER', hasData: false, contextText: '' };
      }
      const top = batters[0];
      return {
        intent: 'TOP_SCORER',
        hasData: true,
        contextText: `Match ${match.id} Innings ${match.innings} Top Scorer: ${top.playerName} (${top.runs} runs off ${top.balls} balls, ${top.fours} fours, ${top.sixes} sixes).`,
        deterministicFact: `${top.playerName} is currently the top scorer with ${top.runs} runs.`,
      };
    }

    if (/\b(bowler|most\s*wickets|leading\s*wicket|bowling)\b/.test(lower)) {
      const bowlers = await this.matchQueryRepo.getBowlerStats(
        match.id,
        match.matchCycle,
        match.innings,
      );
      if (bowlers.length === 0) {
        return { intent: 'BOWLERS', hasData: false, contextText: '' };
      }
      const topBowler = bowlers[0];
      return {
        intent: 'BOWLERS',
        hasData: true,
        contextText: `Current bowler: ${match.currentBowler}. Leading wicket-taker: ${topBowler.bowlerName} (${topBowler.wickets} wickets, ${topBowler.runsConceded} runs conceded).`,
        deterministicFact: `${topBowler.bowlerName} leads the bowling with ${topBowler.wickets} wickets.`,
      };
    }

    if (
      /\b(projected|projection|forecast|final\s*score|expected\s*total|target\s*total|predict\s*total)\b/.test(
        lower,
      )
    ) {
      const [battingStats, recentBalls] = await Promise.all([
        this.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
        this.ballQueryRepo ? this.ballQueryRepo.getLatestBalls(match.id, 30) : Promise.resolve([]),
      ]);
      const insights = buildLiveMatchMlInsights({ match, recentBalls, battingStats });
      return {
        intent: 'PROJECTED_SCORE',
        hasData: true,
        contextText: `Current Innings ${match.innings}: ${match.runs}/${match.wickets} in ${overs} overs (CRR ${runRate}). Local ${insights.modelName} (trained on ${insights.trainedOnMatches} matches from ${insights.dataset}, MAE ${insights.projectedScoreMae}) projects final score ${insights.projectedTotal} runs (range ${insights.projectedRange.low}-${insights.projectedRange.high}).`,
        deterministicFact: `Based on our local model trained on ${insights.trainedOnMatches} matches, the projected final score is around ${insights.projectedTotal} runs (${insights.projectedRange.low} to ${insights.projectedRange.high}).`,
      };
    }

    if (/\b(bucket|predict\s*over|next\s*over|over\s*prediction)\b/.test(lower)) {
      const [battingStats, recentBalls] = await Promise.all([
        this.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
        this.ballQueryRepo ? this.ballQueryRepo.getLatestBalls(match.id, 30) : Promise.resolve([]),
      ]);
      const insights = buildLiveMatchMlInsights({ match, recentBalls, battingStats });
      if (!insights.recommendedBucket || insights.nextOverNumber === null) {
        return { intent: 'OVER_ADVICE', hasData: false, contextText: '' };
      }
      return {
        intent: 'OVER_ADVICE',
        hasData: true,
        contextText: `For Over ${insights.nextOverNumber}, the local ML classifier favors the ${insights.recommendedBucket} runs bucket (0-5: ${insights.bucketProbabilities['0-5']}%, 6-10: ${insights.bucketProbabilities['6-10']}%, 11+: ${insights.bucketProbabilities['11+']}%).`,
        deterministicFact: `For Over ${insights.nextOverNumber}, the local ML model favors ${insights.recommendedBucket} runs (${insights.bucketProbabilities[insights.recommendedBucket]}% probability).`,
      };
    }

    if (/\b(wicket|wickets|out)\b/.test(lower)) {
      return {
        intent: 'WICKETS',
        hasData: true,
        contextText: `Innings ${match.innings}: ${match.wickets} wickets have fallen; score is ${match.runs}/${match.wickets} in ${overs} overs.`,
        deterministicFact: `${match.wickets} wickets have fallen so far.`,
      };
    }

    if (/\b(run\s*rate|crr|rate)\b/.test(lower)) {
      return {
        intent: 'RUN_RATE',
        hasData: true,
        contextText: `Score: ${match.runs}/${match.wickets} in ${overs} overs. Current run rate: ${runRate} runs per over.`,
        deterministicFact: `The current run rate is ${runRate}.`,
      };
    }

    if (/\b(score|runs|overs|status|batting|batsman|partnership|teams|venue|match)\b/.test(lower)) {
      const cfg = getMatchContextConfig(match.id);
      return {
        intent: 'SCORE',
        hasData: true,
        contextText: `${cfg.title} (${cfg.competition}, ${cfg.venue}) [${match.status}], Innings ${match.innings}: ${match.runs}/${match.wickets} in ${overs} overs (CRR ${runRate}). Batters: ${match.currentBatsman} and ${match.nonStriker}. Bowler: ${match.currentBowler}.`,
        deterministicFact: `${cfg.shortTitle}: ${match.runs}/${match.wickets} in ${overs} overs.`,
      };
    }

    // Unrecognized general question -> treat as missing data to prevent hallucination.
    return {
      intent: 'MISSING_DATA',
      hasData: false,
      contextText: '',
    };
  }
}
