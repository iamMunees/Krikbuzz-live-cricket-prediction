import type {
  LeaderboardEntryEntity,
  PredictionBucket,
  PredictionEntity,
  PredictionStatus,
} from '../../../domain/entities/Prediction';

export interface PredictionResponseDto {
  id: string;
  userId: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  points: number;
  createdAt: string;
  lockedAt: string | null;
  scoredAt: string | null;
}

export interface LeaderboardResponseDto {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  correctPredictions: number;
  earliestPredictionAt: string;
}

/**
 * Maps internal PredictionEntity to PredictionResponseDto.
 */
export function toPredictionResponseDto(entity: PredictionEntity): PredictionResponseDto {
  return {
    id: entity.id,
    userId: entity.userId,
    matchId: entity.matchId,
    matchCycle: entity.matchCycle,
    innings: entity.innings,
    overNumber: entity.overNumber,
    bucket: entity.bucket,
    status: entity.status,
    points: entity.points,
    createdAt: entity.createdAt.toISOString(),
    lockedAt: entity.lockedAt ? entity.lockedAt.toISOString() : null,
    scoredAt: entity.scoredAt ? entity.scoredAt.toISOString() : null,
  };
}

/**
 * Maps LeaderboardEntryEntity list to ranked LeaderboardResponseDto items.
 */
export function toLeaderboardResponseDtoList(
  entries: LeaderboardEntryEntity[],
): LeaderboardResponseDto[] {
  return entries.map((entry, idx) => ({
    rank: idx + 1,
    userId: entry.userId,
    userName: entry.userName ?? 'Fan',
    totalPoints: entry.totalPoints,
    correctPredictions: entry.correctPredictions,
    earliestPredictionAt: entry.earliestPredictionAt.toISOString(),
  }));
}
