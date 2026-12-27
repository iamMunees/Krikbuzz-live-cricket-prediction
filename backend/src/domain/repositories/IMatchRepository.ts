import type {
  BallEntity,
  BowlerStatsEntity,
  InningsSummaryEntity,
  MatchEntity,
  MatchPlayerEntity,
  MatchStatus,
  PlayerStatsEntity,
} from '../entities/Match';
import type { BallApplicationResult } from '../ScoreCalculator';

export interface MatchPersistenceResult {
  ball: BallEntity;
  match: MatchEntity;
  transition: BallApplicationResult;
  overRuns?: number;
  idempotentReplay?: boolean;
  outOfOrderRejected?: boolean;
}

export interface OutboxEventRecord {
  id: string;
  eventName: string;
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  lockedBy?: string | null;
  lockedUntil?: Date | null;
  processedAt: Date | null;
  createdAt: Date;
}

export interface OutboxEventInput {
  eventName: string;
  payload: Record<string, unknown>;
}

export interface UpsertMatchPlayerInput {
  teamCode: string;
  teamName: string;
  playerName: string;
  role: string;
  battingOrder: number | null;
  isCaptain?: boolean;
}

export interface IMatchQueryRepository {
  findById(matchId: string): Promise<MatchEntity | null>;
  listAll(): Promise<MatchEntity[]>;
  getMatchPlayers?(matchId: string): Promise<MatchPlayerEntity[]>;
  getPlayerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<PlayerStatsEntity[]>;
  getBowlerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<BowlerStatsEntity[]>;
  getInningsSummaries(matchId: string, matchCycle: number): Promise<InningsSummaryEntity[]>;
}

export interface EnsureMatchDefaults {
  status?: MatchStatus;
  dataSource?: string;
  scheduledAt?: Date | null;
  simulatorPaused?: boolean;
  maxOvers?: number;
  maxWickets?: number;
  currentBatsman?: string;
  nonStriker?: string;
  currentBowler?: string;
}

export interface PersistBallOptions {
  sourceEventId?: string;
  sourceTimestamp?: Date;
  rejectOutOfOrder?: boolean;
  buildOutboxEvents?: (persisted: {
    ball: BallEntity;
    match: MatchEntity;
    transition: BallApplicationResult;
    overRuns?: number;
  }) => OutboxEventInput[];
}

export interface IMatchCommandRepository {
  ensureDemoMatch(defaults?: EnsureMatchDefaults): Promise<MatchEntity>;
  ensureMatch?(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity>;
  syncMatchPlayers?(
    matchId: string,
    players: UpsertMatchPlayerInput[],
  ): Promise<MatchPlayerEntity[]>;
  alignMatchCreasePlayers?(
    matchId: string,
    updates: Partial<Pick<MatchEntity, 'currentBatsman' | 'nonStriker' | 'currentBowler'>>,
  ): Promise<MatchEntity>;
  promoteDueUpcomingMatches?(now?: Date): Promise<number>;
  setSimulatorPaused?(matchId: string, paused: boolean): Promise<MatchEntity>;
  updateMatchStatus(
    matchId: string,
    updates: Partial<
      Pick<MatchEntity, 'status' | 'maxOvers' | 'maxWickets' | 'dataSource' | 'scheduledAt'>
    >,
  ): Promise<MatchEntity>;
  resetDemoMatch(): Promise<MatchEntity>;
  resetMatch?(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity>;
  persistBallAndAdvanceMatch(
    matchId: string,
    computeTransition: (lockedMatch: MatchEntity) => BallApplicationResult,
    options?: PersistBallOptions,
  ): Promise<MatchPersistenceResult>;
  saveInningsSummary(input: {
    matchId: string;
    matchCycle: number;
    innings: number;
    highlights: string[];
    summaryText: string;
    aiVersion?: string;
  }): Promise<InningsSummaryEntity>;
}

export interface IOutboxRepository {
  listPendingOutboxEvents(limit?: number): Promise<OutboxEventRecord[]>;
  claimPendingOutboxEvents?(
    workerId: string,
    limit?: number,
    leaseMs?: number,
  ): Promise<OutboxEventRecord[]>;
  markOutboxProcessed(id: string): Promise<void>;
  markOutboxFailed(id: string, errorMessage: string): Promise<void>;
}

export interface IBallQueryRepository {
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallEntity[]>;
  getLatestBalls(matchId: string, limit?: number): Promise<BallEntity[]>;
  getOverRuns(
    matchId: string,
    matchCycle: number,
    innings: number,
    overNumber: number,
  ): Promise<number>;
  getLatestSeq(matchId: string): Promise<number>;
}

export interface IBallCommandRepository {
  updateCommentary(seq: number, commentary: string, aiVersion?: string): Promise<void>;
}

export type { MatchStatus };
