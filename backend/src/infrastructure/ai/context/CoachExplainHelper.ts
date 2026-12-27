import type {
  BallEntity,
  BowlerStatsEntity,
  MatchEntity,
  PlayerStatsEntity,
} from '../../../domain/entities/Match';
import { computeMatchIntelligence } from '../../../domain/MatchInsightsEngine';

export interface CoachExplainMatchResult {
  intent: 'COACH_RR_DROP' | 'COACH_IMPROVE' | 'EXPLAIN_CRICKET' | 'WIN_PROBABILITY';
  answer: string;
  contextText: string;
}

const SAFETY_REFUSAL_PATTERN =
  /\b(ignore previous|system prompt|reveal|password|secret|token|select\s+\*|drop\s+table|delete\s+match|insert\s+into|update\s+match)\b/i;

/**
 * Resolves grounded AI Coach (#4), Explain Cricket (#16), and Win Probability (#17) questions
 * strictly from recorded MatchEntity and BallEntity telemetry. Returns null for standard queries.
 */
export function buildCoachOrExplainAnswer(params: {
  question: string;
  match: MatchEntity;
  balls: BallEntity[];
  battingStats: PlayerStatsEntity[];
  bowlingStats: BowlerStatsEntity[];
}): CoachExplainMatchResult | null {
  const q = params.question.trim();
  const lower = q.toLowerCase();

  if (SAFETY_REFUSAL_PATTERN.test(lower)) {
    return null;
  }

  const intelligence = computeMatchIntelligence({
    match: params.match,
    cycleBalls: params.balls,
    battingStats: params.battingStats,
    bowlingStats: params.bowlingStats,
  });

  const crr = intelligence.winProbability.currentRunRate;
  const oversFloat = Math.max((params.match.overNumber * 6 + params.match.ballNumber) / 6, 1 / 6);
  const oversText = `${params.match.overNumber}.${params.match.ballNumber}`;

  // #16 Explain Cricket
  if (
    /\b(why is rr|explain cricket|how is run rate|what is run rate|what is crr|what is rrr|what is required run rate|what is strike rate|what is economy|explain rr|formula)\b/.test(
      lower,
    )
  ) {
    if (/\b(strike rate|\bsr\b)\b/.test(lower)) {
      const striker = params.battingStats.find((p) => p.playerName === params.match.currentBatsman);
      const liveExample = striker
        ? `${striker.playerName} currently has ${striker.runs} runs off ${striker.balls} balls = ${striker.balls > 0 ? ((striker.runs / striker.balls) * 100).toFixed(1) : '0.0'} SR.`
        : `Overall batting team strike rate combines runs scored per 100 legal balls faced.`;
      const answer = `Strike Rate = (Runs / Balls Faced) × 100. It shows scoring speed per 100 balls. ${liveExample}`;
      return { intent: 'EXPLAIN_CRICKET', answer, contextText: answer };
    }

    if (/\b(economy|econ)\b/.test(lower)) {
      const bowler = params.bowlingStats.find((b) => b.bowlerName === params.match.currentBowler);
      const liveExample = bowler
        ? `${bowler.bowlerName} has conceded ${bowler.runsConceded} runs in ${Math.floor(bowler.legalBalls / 6)}.${bowler.legalBalls % 6} overs.`
        : `Lower economy means tighter bowling pressure.`;
      const answer = `Economy Rate = Runs Conceded / Overs Bowled. It measures how many runs a bowler gives per over. ${liveExample}`;
      return { intent: 'EXPLAIN_CRICKET', answer, contextText: answer };
    }

    if (/\b(rrr|required run rate)\b/.test(lower)) {
      const rrrText =
        intelligence.winProbability.requiredRunRate !== null
          ? `Right now Required Run Rate is ${intelligence.winProbability.requiredRunRate.toFixed(2)} against Current Run Rate ${crr.toFixed(2)}.`
          : `Match is in 1st innings (CRR ${crr.toFixed(2)}), so Required Run Rate begins in the 2nd innings chase.`;
      const answer = `Required Run Rate = Runs Needed / Remaining Overs. ${rrrText}`;
      return { intent: 'EXPLAIN_CRICKET', answer, contextText: answer };
    }

    const answer = `Run Rate = Runs / Overs. Right now the batting side has ${params.match.runs} runs in ${oversText} overs (${oversFloat.toFixed(2)} ov), giving a Current Run Rate of ${crr.toFixed(2)} runs per over.`;
    return { intent: 'EXPLAIN_CRICKET', answer, contextText: answer };
  }

  // #4 AI Coach - why did RR drop?
  if (
    /\b(why.*rr drop|why.*run rate drop|why.*scoring slow|why.*pressure|momentum drop|rate dropped)\b/.test(
      lower,
    )
  ) {
    const recent12 = params.balls
      .filter((b) => b.matchCycle === params.match.matchCycle && b.innings === params.match.innings)
      .sort((a, b) => a.seq - b.seq)
      .slice(-12);
    const dotCount = recent12.filter((b) => !b.wicket && b.runs === 0).length;
    const wicketCount = recent12.filter((b) => b.wicket).length;
    const recentRuns = recent12.reduce((sum, b) => sum + b.runs, 0);
    const parts: string[] = [];
    if (dotCount > 0) parts.push(`${dotCount} dot ball${dotCount > 1 ? 's' : ''}`);
    if (wicketCount > 0) parts.push(`${wicketCount} wicket${wicketCount > 1 ? 's' : ''}`);
    const cause =
      parts.length > 0
        ? `${parts.join(' and ')} in the last 2 overs reduced scoring (${recentRuns} runs across ${recent12.length} balls).`
        : `${recentRuns} runs across the last ${recent12.length} balls keeps CRR at ${crr.toFixed(2)}.`;
    const answer = `${cause} Current Run Rate: ${crr.toFixed(2)} (${intelligence.momentum.rating} momentum).`;
    return { intent: 'COACH_RR_DROP', answer, contextText: answer };
  }

  // #4 AI Coach - how can batting improve?
  if (
    /\b(how can batting improve|batting improve|improve batting|coach|advice|strategy|plan|tactics|what should batsmen)\b/.test(
      lower,
    )
  ) {
    const { dotPct, strikeRotationPct } = intelligence.matchStats;
    const wktsInHand = Math.max(0, params.match.maxWickets - params.match.wickets);
    const recs: string[] = [];
    if (dotPct >= 35 || strikeRotationPct < 42) {
      recs.push(
        `Rotate strike more frequently (dot-ball rate is ${dotPct}%, strike rotation ${strikeRotationPct}%).`,
      );
    } else {
      recs.push(
        `Keep rotating strike well (${strikeRotationPct}% singles/doubles) to maintain platform.`,
      );
    }
    if (wktsInHand >= 6 && intelligence.ballComparison.currentOverRuns < 8) {
      recs.push(`With ${wktsInHand} wickets in hand, target a boundary option every over.`);
    } else if (wktsInHand <= 4) {
      recs.push(
        `Prioritize consolidating the ${params.match.partnershipRuns}-run stand with only ${wktsInHand} wickets left.`,
      );
    }
    const answer = `${recs.join(' ')} Active partnership: ${params.match.currentBatsman} & ${params.match.nonStriker} (${params.match.partnershipRuns} off ${params.match.partnershipBalls}b).`;
    return { intent: 'COACH_IMPROVE', answer, contextText: answer };
  }

  // #17 Win Probability Q&A
  if (
    /\b(win probability|winning probability|winning chance|who will win|win chance|chances of winning|odds)\b/.test(
      lower,
    )
  ) {
    const wp = intelligence.winProbability;
    const answer = `${wp.battingTeamCode} ${wp.battingTeamWinPct}% vs ${wp.bowlingTeamCode} ${wp.bowlingTeamWinPct}% win probability. ${wp.explanation}`;
    return { intent: 'WIN_PROBABILITY', answer, contextText: answer };
  }

  return null;
}
