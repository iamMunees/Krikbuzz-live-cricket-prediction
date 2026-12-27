export type MatchStatus = 'UPCOMING' | 'LIVE' | 'INNINGS_BREAK' | 'FINISHED';
export type MatchDataSource = 'SIMULATOR' | 'OFFICIAL_FEED';
export type BallOutcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W';
export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type DismissalType =
  'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET' | 'OTHER';

export interface MatchEntity {
  id: string;
  status: MatchStatus;
  dataSource?: string;
  scheduledAt?: Date | null;
  simulatorPaused?: boolean;
  matchCycle: number;
  innings: number;
  innings1Runs: number;
  innings1Wickets: number;
  runs: number;
  wickets: number;
  overNumber: number;
  ballNumber: number;
  currentBatsman: string;
  nonStriker: string;
  currentBowler: string;
  partnershipRuns: number;
  partnershipBalls: number;
  maxOvers: number;
  maxWickets: number;
  updatedAt: Date;
}

export interface BallEntity {
  id: string;
  matchId: string;
  matchCycle: number;
  seq: number;
  sourceEventId?: string | null;
  sourceTimestamp?: Date | null;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  wicket: boolean;
  dismissalType?: string | null;
  batsmanName: string | null;
  bowlerName: string | null;
  scoreRuns: number;
  scoreWickets: number;
  commentary: string | null;
  aiVersion: string | null;
  timestamp: Date;
}

export interface MatchPlayerEntity {
  id: string;
  matchId: string;
  teamCode: string;
  teamName: string;
  playerName: string;
  role: string;
  battingOrder: number | null;
  isCaptain: boolean;
}

export interface PlayerStatsEntity {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  playerName: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  updatedAt: Date;
}

export interface BowlerStatsEntity {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  bowlerName: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  updatedAt: Date;
}

export interface InningsSummaryEntity {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  highlights: string[];
  summaryText: string;
  aiVersion: string | null;
  createdAt: Date;
}

/**
 * Formats integer overNumber and ballNumber into standard cricket overs notation (e.g. "12.4").
 */
export function formatOversDisplay(overNumber: number, ballNumber: number): string {
  return `${overNumber}.${ballNumber}`;
}
