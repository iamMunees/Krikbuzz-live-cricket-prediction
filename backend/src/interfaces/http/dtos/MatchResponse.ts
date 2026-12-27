import {
  buildMatchPlayersSeed,
  getMatchContextConfig,
  type MatchCatalogEntry,
  type TeamIdentityConfig,
} from '../../../config/matches';
import {
  formatOversDisplay,
  type BowlerStatsEntity,
  type InningsSummaryEntity,
  type MatchEntity,
  type MatchPlayerEntity,
  type MatchStatus,
  type PlayerStatsEntity,
} from '../../../domain/entities/Match';
import type { LiveMatchMlInsights } from '../../../domain/ml/CricketPredictorModel';
import type { MatchIntelligenceDto } from '../../../domain/MatchInsightsEngine';

export interface MatchResponseDto {
  id: string;
  status: MatchStatus | 'UPCOMING';
  dataSource: string;
  title: string;
  shortTitle: string;
  competition: string;
  venue: string;
  format: string;
  homeTeam: TeamIdentityConfig;
  awayTeam: TeamIdentityConfig;
  ballIntervalMs: number;
  matchCycle: number;
  innings: number;
  innings1Runs: number;
  innings1Wickets: number;
  runs: number;
  wickets: number;
  overs: string;
  overNumber: number;
  ballNumber: number;
  currentBatsman: string;
  nonStriker: string;
  currentBowler: string;
  partnershipRuns: number;
  partnershipBalls: number;
  maxOvers: number;
  maxWickets: number;
  updatedAt: string;
  scheduledAt?: string;
  startTimeLabel?: string;
}

export interface UpcomingMatchSummaryDto {
  id: string;
  status: 'UPCOMING';
  title: string;
  shortTitle: string;
  competition: string;
  venue: string;
  format: string;
  homeTeam: TeamIdentityConfig;
  awayTeam: TeamIdentityConfig;
  scheduledAt: string;
  startTimeLabel: string;
  battingLineup: readonly string[];
  bowlingAttack: readonly string[];
}

export interface MatchPlayerDto {
  playerName: string;
  teamCode: string;
  teamName: string;
  role: string;
  battingOrder: number | null;
  isCaptain: boolean;
}

export interface MatchDetailResponseDto extends MatchResponseDto {
  onlineFans: number;
  battingStats: Array<{
    playerName: string;
    teamCode: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
    isOut: boolean;
  }>;
  bowlingStats: Array<{
    bowlerName: string;
    teamCode: string;
    overs: string;
    runsConceded: number;
    wickets: number;
    economy: number;
  }>;
  inningsSummaries: Array<{
    innings: number;
    highlights: string[];
    summaryText: string;
  }>;
  players: MatchPlayerDto[];
  mlInsights?: LiveMatchMlInsights;
  intelligence?: MatchIntelligenceDto;
  battingLineup?: readonly string[];
  bowlingAttack?: readonly string[];
}

/**
 * Maps internal MatchEntity to safe public MatchResponseDto enriched with configured match metadata.
 */
export function toMatchResponseDto(match: MatchEntity, ballIntervalMs = 3000): MatchResponseDto {
  const cfg = getMatchContextConfig(match.id);
  return {
    id: match.id,
    status: match.status,
    dataSource: match.dataSource ?? 'SIMULATOR',
    title: cfg.title,
    shortTitle: cfg.shortTitle,
    competition: cfg.competition,
    venue: cfg.venue,
    format: cfg.format,
    homeTeam: cfg.homeTeam,
    awayTeam: cfg.awayTeam,
    ballIntervalMs,
    matchCycle: match.matchCycle,
    innings: match.innings,
    innings1Runs: match.innings1Runs,
    innings1Wickets: match.innings1Wickets,
    runs: match.runs,
    wickets: match.wickets,
    overs: formatOversDisplay(match.overNumber, match.ballNumber),
    overNumber: match.overNumber,
    ballNumber: match.ballNumber,
    currentBatsman: match.currentBatsman,
    nonStriker: match.nonStriker,
    currentBowler: match.currentBowler,
    partnershipRuns: match.partnershipRuns,
    partnershipBalls: match.partnershipBalls,
    maxOvers: match.maxOvers,
    maxWickets: match.maxWickets,
    ...(match.scheduledAt ? { scheduledAt: match.scheduledAt.toISOString() } : {}),
    updatedAt: match.updatedAt.toISOString(),
  };
}

const DEFAULT_FIXTURE_EPOCH_MS = Date.UTC(2026, 11, 26, 12, 0, 0);

/**
 * Maps an upcoming catalog fixture and optional persisted row to a deterministic summary DTO.
 */
export function toUpcomingMatchSummaryDto(
  entry: MatchCatalogEntry,
  persisted?: MatchEntity | null,
): UpcomingMatchSummaryDto {
  const offsetMs = (entry.scheduledStartOffsetMinutes ?? 120) * 60_000;
  const scheduledAt =
    persisted?.scheduledAt?.toISOString() ??
    entry.scheduledAtIso ??
    new Date(DEFAULT_FIXTURE_EPOCH_MS + offsetMs).toISOString();
  return {
    id: entry.id,
    status: 'UPCOMING',
    title: entry.title,
    shortTitle: entry.shortTitle,
    competition: entry.competition,
    venue: entry.venue,
    format: entry.format,
    homeTeam: entry.homeTeam,
    awayTeam: entry.awayTeam,
    scheduledAt,
    startTimeLabel: entry.startTimeLabel ?? 'Upcoming',
    battingLineup: entry.battingLineup,
    bowlingAttack: entry.bowlingAttack,
  };
}

/**
 * Maps an upcoming fixture to MatchDetailResponseDto for match preview display.
 */
export function toUpcomingMatchDetailDto(
  entry: MatchCatalogEntry,
  ballIntervalMs = 3000,
  persisted?: MatchEntity | null,
): MatchDetailResponseDto {
  const summary = toUpcomingMatchSummaryDto(entry, persisted);
  return {
    id: summary.id,
    status: 'UPCOMING',
    dataSource: persisted?.dataSource ?? 'SIMULATOR',
    title: summary.title,
    shortTitle: summary.shortTitle,
    competition: summary.competition,
    venue: summary.venue,
    format: summary.format,
    homeTeam: summary.homeTeam,
    awayTeam: summary.awayTeam,
    ballIntervalMs,
    matchCycle: 1,
    innings: 1,
    innings1Runs: 0,
    innings1Wickets: 0,
    runs: 0,
    wickets: 0,
    overs: '0.0',
    overNumber: 0,
    ballNumber: 0,
    currentBatsman: entry.battingLineup[0] ?? 'TBD',
    nonStriker: entry.battingLineup[1] ?? 'TBD',
    currentBowler: entry.bowlingAttack[0] ?? 'TBD',
    partnershipRuns: 0,
    partnershipBalls: 0,
    maxOvers: entry.maxOvers ?? 20,
    maxWickets: entry.maxWickets ?? 10,
    updatedAt: new Date().toISOString(),
    scheduledAt: summary.scheduledAt,
    startTimeLabel: summary.startTimeLabel,
    onlineFans: 0,
    battingStats: [],
    bowlingStats: [],
    inningsSummaries: [],
    players: buildMatchPlayersSeed(entry).map((p) => ({
      ...p,
      isCaptain: Boolean(p.isCaptain),
    })),
    battingLineup: entry.battingLineup,
    bowlingAttack: entry.bowlingAttack,
  };
}

/**
 * Maps MatchEntity plus batting/bowling stats, players, and summaries to MatchDetailResponseDto.
 */
export function toMatchDetailResponseDto(params: {
  match: MatchEntity;
  battingStats: PlayerStatsEntity[];
  bowlingStats: BowlerStatsEntity[];
  inningsSummaries: InningsSummaryEntity[];
  players?: MatchPlayerEntity[];
  onlineFans?: number;
  mlInsights?: LiveMatchMlInsights;
  intelligence?: MatchIntelligenceDto;
  ballIntervalMs?: number;
}): MatchDetailResponseDto {
  const cfg = getMatchContextConfig(params.match.id);
  const battingTeamCode = params.match.innings === 2 ? cfg.awayTeam.code : cfg.homeTeam.code;
  const bowlingTeamCode = params.match.innings === 2 ? cfg.homeTeam.code : cfg.awayTeam.code;
  const resolvedPlayers: MatchPlayerDto[] =
    params.players && params.players.length > 0
      ? params.players.map((p) => ({
          playerName: p.playerName,
          teamCode: p.teamCode,
          teamName: p.teamName,
          role: p.role,
          battingOrder: p.battingOrder,
          isCaptain: p.isCaptain,
        }))
      : buildMatchPlayersSeed(cfg).map((p) => ({
          ...p,
          isCaptain: Boolean(p.isCaptain),
        }));

  return {
    ...toMatchResponseDto(params.match, params.ballIntervalMs),
    onlineFans: params.onlineFans ?? 0,
    battingLineup: params.match.innings === 2 ? cfg.innings2BattingLineup : cfg.battingLineup,
    bowlingAttack: params.match.innings === 2 ? cfg.innings2BowlingAttack : cfg.bowlingAttack,
    players: resolvedPlayers,
    battingStats: params.battingStats.map((p) => ({
      playerName: p.playerName,
      teamCode: battingTeamCode,
      runs: p.runs,
      balls: p.balls,
      fours: p.fours,
      sixes: p.sixes,
      strikeRate: p.balls > 0 ? Number(((p.runs / p.balls) * 100).toFixed(1)) : 0,
      isOut: p.isOut,
    })),
    bowlingStats: params.bowlingStats.map((b) => {
      const completedOvers = Math.floor(b.legalBalls / 6);
      const remBalls = b.legalBalls % 6;
      const oversDecimal = b.legalBalls / 6;
      return {
        bowlerName: b.bowlerName,
        teamCode: bowlingTeamCode,
        overs: `${completedOvers}.${remBalls}`,
        runsConceded: b.runsConceded,
        wickets: b.wickets,
        economy: oversDecimal > 0 ? Number((b.runsConceded / oversDecimal).toFixed(2)) : 0,
      };
    }),
    inningsSummaries: params.inningsSummaries.map((s) => ({
      innings: s.innings,
      highlights: s.highlights,
      summaryText: s.summaryText,
    })),
    mlInsights: params.mlInsights,
    intelligence: params.intelligence,
  };
}
