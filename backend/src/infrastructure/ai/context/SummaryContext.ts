import type { BowlerStatsEntity, PlayerStatsEntity } from '../../../domain/entities/Match';

/**
 * Builds compact scorecard context for G2 AI Innings Summary (max 3 grounded highlights).
 */
export function buildSummaryContext(params: {
  innings: number;
  runs: number;
  wickets: number;
  overs: string;
  batters: PlayerStatsEntity[];
  bowlers: BowlerStatsEntity[];
}): string {
  const topBatters = params.batters
    .slice(0, 3)
    .map((b) => `${b.playerName}: ${b.runs} (${b.balls}b, ${b.fours}x4, ${b.sixes}x6)`)
    .join('; ');
  const topBowlers = params.bowlers
    .slice(0, 2)
    .map((b) => `${b.bowlerName}: ${b.wickets}/${b.runsConceded}`)
    .join('; ');

  return [
    `Innings ${params.innings} Total: ${params.runs}/${params.wickets} in ${params.overs} overs.`,
    topBatters ? `Top Batters: ${topBatters}.` : '',
    topBowlers ? `Top Bowlers: ${topBowlers}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
