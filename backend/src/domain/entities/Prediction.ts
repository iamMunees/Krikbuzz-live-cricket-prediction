export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'OPEN' | 'LOCKED' | 'SCORED';

export interface PredictionEntity {
  id: string;
  userId: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  points: number;
  createdAt: Date;
  lockedAt: Date | null;
  scoredAt: Date | null;
}

export interface LeaderboardEntryEntity {
  id: string;
  matchId: string;
  matchCycle: number;
  userId: string;
  userName?: string;
  totalPoints: number;
  correctPredictions: number;
  earliestPredictionAt: Date;
  updatedAt: Date;
}
