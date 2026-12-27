import type { PrismaClient } from '@prisma/client';
import type { LeaderboardEntryEntity } from '../../domain/entities/Prediction';
import type {
  ILeaderboardCommandRepository,
  ILeaderboardQueryRepository,
} from '../../domain/repositories/IPredictionRepository';

/**
 * Prisma-backed CQRS Query repository for sorted live leaderboard reads.
 */
export class LeaderboardQueryRepository implements ILeaderboardQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getTopEntries(
    matchId: string,
    matchCycle: number,
    limit = 20,
  ): Promise<LeaderboardEntryEntity[]> {
    const rows = await this.prisma.leaderboard.findMany({
      where: { matchId, matchCycle },
      include: { user: { select: { name: true } } },
      orderBy: [
        { totalPoints: 'desc' },
        { correctPredictions: 'desc' },
        { earliestPredictionAt: 'asc' },
      ],
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      matchId: row.matchId,
      matchCycle: row.matchCycle,
      userId: row.userId,
      userName: row.user.name,
      totalPoints: row.totalPoints,
      correctPredictions: row.correctPredictions,
      earliestPredictionAt: row.earliestPredictionAt,
      updatedAt: row.updatedAt,
    }));
  }
}

/**
 * Prisma-backed CQRS Command repository updating leaderboard totals atomically.
 */
export class LeaderboardCommandRepository implements ILeaderboardCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async recordScoredPrediction(params: {
    matchId: string;
    matchCycle: number;
    userId: string;
    pointsEarned: number;
    isCorrect: boolean;
    predictionCreatedAt: Date;
  }): Promise<LeaderboardEntryEntity> {
    const existing = await this.prisma.leaderboard.findUnique({
      where: {
        matchId_matchCycle_userId: {
          matchId: params.matchId,
          matchCycle: params.matchCycle,
          userId: params.userId,
        },
      },
    });

    const earliest =
      existing && existing.earliestPredictionAt < params.predictionCreatedAt
        ? existing.earliestPredictionAt
        : params.predictionCreatedAt;

    return this.prisma.leaderboard.upsert({
      where: {
        matchId_matchCycle_userId: {
          matchId: params.matchId,
          matchCycle: params.matchCycle,
          userId: params.userId,
        },
      },
      create: {
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        userId: params.userId,
        totalPoints: params.pointsEarned,
        correctPredictions: params.isCorrect ? 1 : 0,
        earliestPredictionAt: earliest,
      },
      update: {
        totalPoints: { increment: params.pointsEarned },
        correctPredictions: { increment: params.isCorrect ? 1 : 0 },
        earliestPredictionAt: earliest,
      },
    });
  }
}
