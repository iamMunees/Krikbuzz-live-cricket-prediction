import type { MatchEntity } from '../entities/Match';
import type {
  LeaderboardEntryEntity,
  PredictionBucket,
  PredictionEntity,
} from '../entities/Prediction';

export interface CreatePredictionInput {
  userId: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  bucket: PredictionBucket;
}

export interface AtomicScoreParams {
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  overRuns: number;
  scoreFn: (bucket: PredictionBucket, overRuns: number) => { points: number; isCorrect: boolean };
}

export interface IPredictionQueryRepository {
  findExisting(params: {
    userId: string;
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity | null>;
  listByUser(userId: string, matchId: string, matchCycle: number): Promise<PredictionEntity[]>;
  listAllByUser?(userId: string, limit?: number): Promise<PredictionEntity[]>;
  listByOverForScoring(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity[]>;
  getBucketDistribution(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<Record<PredictionBucket, number>>;
}

export interface IPredictionCommandRepository {
  createPrediction(input: CreatePredictionInput): Promise<PredictionEntity>;
  createPredictionIfOpen?(
    input: {
      userId: string;
      matchId: string;
      overNumber: number;
      bucket: PredictionBucket;
      fallbackMatch?: MatchEntity;
    },
    isOpen: (lockedMatch: MatchEntity) => boolean,
  ): Promise<PredictionEntity>;
  lockOpenPredictions(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<number>;
  markPredictionScored(id: string, points: number): Promise<PredictionEntity>;
  scoreOverAtomically?(params: AtomicScoreParams): Promise<number>;
}

export interface ILeaderboardQueryRepository {
  getTopEntries(
    matchId: string,
    matchCycle: number,
    limit?: number,
  ): Promise<LeaderboardEntryEntity[]>;
}

export interface ILeaderboardCommandRepository {
  recordScoredPrediction(params: {
    matchId: string;
    matchCycle: number;
    userId: string;
    pointsEarned: number;
    isCorrect: boolean;
    predictionCreatedAt: Date;
  }): Promise<LeaderboardEntryEntity>;
}
