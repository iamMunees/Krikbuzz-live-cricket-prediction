import type {
  PredictionBucket as PrismaPredictionBucket,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import type { MatchEntity } from '../../domain/entities/Match';
import type { PredictionBucket, PredictionEntity } from '../../domain/entities/Prediction';
import type {
  AtomicScoreParams,
  CreatePredictionInput,
  IPredictionCommandRepository,
  IPredictionQueryRepository,
} from '../../domain/repositories/IPredictionRepository';
import { ConflictError, LockedError, NotFoundError } from '../../shared/errors/AppError';

function toPrismaBucket(bucket: PredictionBucket): PrismaPredictionBucket {
  if (bucket === '0-5') return 'ZERO_TO_FIVE';
  if (bucket === '6-10') return 'SIX_TO_TEN';
  return 'ELEVEN_PLUS';
}

function fromPrismaBucket(bucket: PrismaPredictionBucket): PredictionBucket {
  if (bucket === 'ZERO_TO_FIVE') return '0-5';
  if (bucket === 'SIX_TO_TEN') return '6-10';
  return '11+';
}

function mapPredictionRow(row: {
  id: string;
  userId: string;
  matchId: string;
  matchCycle: number;
  innings: number;
  overNumber: number;
  bucket: PrismaPredictionBucket;
  status: 'OPEN' | 'LOCKED' | 'SCORED';
  points: number;
  createdAt: Date;
  lockedAt: Date | null;
  scoredAt: Date | null;
}): PredictionEntity {
  return {
    ...row,
    bucket: fromPrismaBucket(row.bucket),
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as Prisma.PrismaClientKnownRequestError).code === 'P2002'
  );
}

/**
 * Prisma-backed CQRS Query repository for predictions.
 */
export class PredictionQueryRepository implements IPredictionQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findExisting(params: {
    userId: string;
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity | null> {
    const row = await this.prisma.predictions.findUnique({
      where: {
        userId_matchId_matchCycle_innings_overNumber: params,
      },
    });
    return row ? mapPredictionRow(row) : null;
  }

  async listByUser(
    userId: string,
    matchId: string,
    matchCycle: number,
  ): Promise<PredictionEntity[]> {
    const rows = await this.prisma.predictions.findMany({
      where: { userId, matchId, matchCycle },
      orderBy: [{ innings: 'asc' }, { overNumber: 'asc' }],
    });
    return rows.map(mapPredictionRow);
  }

  async listAllByUser(userId: string, limit = 200): Promise<PredictionEntity[]> {
    const rows = await this.prisma.predictions.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(mapPredictionRow);
  }

  async listByOverForScoring(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity[]> {
    const rows = await this.prisma.predictions.findMany({
      where: {
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        innings: params.innings,
        overNumber: params.overNumber,
        status: { in: ['OPEN', 'LOCKED'] },
      },
    });
    return rows.map(mapPredictionRow);
  }

  async getBucketDistribution(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<Record<PredictionBucket, number>> {
    const counts: Record<PredictionBucket, number> = { '0-5': 0, '6-10': 0, '11+': 0 };
    const grouped = await this.prisma.predictions.groupBy({
      by: ['bucket'],
      where: params,
      _count: { bucket: true },
    });
    for (const row of grouped) {
      counts[fromPrismaBucket(row.bucket)] = row._count.bucket;
    }
    return counts;
  }
}

/**
 * Prisma-backed CQRS Command repository for atomic prediction acceptance, locking, and idempotent scoring.
 */
export class PredictionCommandRepository implements IPredictionCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createPrediction(input: CreatePredictionInput): Promise<PredictionEntity> {
    try {
      const row = await this.prisma.predictions.create({
        data: {
          userId: input.userId,
          matchId: input.matchId,
          matchCycle: input.matchCycle,
          innings: input.innings,
          overNumber: input.overNumber,
          bucket: toPrismaBucket(input.bucket),
          status: 'OPEN',
        },
      });
      return mapPredictionRow(row);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError('Already predicted for this over');
      }
      throw err;
    }
  }

  /**
   * Acquires the match row lock FOR UPDATE so prediction acceptance never races with ball 1 locking.
   */
  async createPredictionIfOpen(
    input: {
      userId: string;
      matchId: string;
      overNumber: number;
      bucket: PredictionBucket;
    },
    isOpen: (lockedMatch: MatchEntity) => boolean,
  ): Promise<PredictionEntity> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Matches" WHERE id = ${input.matchId} FOR UPDATE`;
        const lockedMatch = await tx.matches.findUnique({ where: { id: input.matchId } });
        if (!lockedMatch) {
          throw new NotFoundError(`Match ${input.matchId} not found`);
        }

        if (!isOpen(lockedMatch)) {
          throw new LockedError('Prediction Locked');
        }

        const existing = await tx.predictions.findUnique({
          where: {
            userId_matchId_matchCycle_innings_overNumber: {
              userId: input.userId,
              matchId: lockedMatch.id,
              matchCycle: lockedMatch.matchCycle,
              innings: lockedMatch.innings,
              overNumber: input.overNumber,
            },
          },
        });
        if (existing) {
          throw new ConflictError('Already predicted for this over');
        }

        const row = await tx.predictions.create({
          data: {
            userId: input.userId,
            matchId: lockedMatch.id,
            matchCycle: lockedMatch.matchCycle,
            innings: lockedMatch.innings,
            overNumber: input.overNumber,
            bucket: toPrismaBucket(input.bucket),
            status: 'OPEN',
          },
        });
        return mapPredictionRow(row);
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError('Already predicted for this over');
      }
      throw err;
    }
  }

  async lockOpenPredictions(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<number> {
    const res = await this.prisma.predictions.updateMany({
      where: {
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        innings: params.innings,
        overNumber: params.overNumber,
        status: 'OPEN',
      },
      data: {
        status: 'LOCKED',
        lockedAt: new Date(),
      },
    });
    return res.count;
  }

  async markPredictionScored(id: string, points: number): Promise<PredictionEntity> {
    const row = await this.prisma.predictions.update({
      where: { id },
      data: {
        status: 'SCORED',
        points,
        scoredAt: new Date(),
      },
    });
    return mapPredictionRow(row);
  }

  /**
   * Atomically scores predictions and updates leaderboard once inside a single DB transaction.
   */
  async scoreOverAtomically(params: AtomicScoreParams): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const pending = await tx.predictions.findMany({
        where: {
          matchId: params.matchId,
          matchCycle: params.matchCycle,
          innings: params.innings,
          overNumber: params.overNumber,
          status: { in: ['OPEN', 'LOCKED'] },
        },
      });

      let scoredCount = 0;
      const now = new Date();

      for (const pred of pending) {
        const outcome = params.scoreFn(fromPrismaBucket(pred.bucket), params.overRuns);
        const claimed = await tx.predictions.updateMany({
          where: { id: pred.id, status: { not: 'SCORED' } },
          data: {
            status: 'SCORED',
            points: outcome.points,
            scoredAt: now,
          },
        });
        if (claimed.count !== 1) continue;

        scoredCount += 1;
        const existingLb = await tx.leaderboard.findUnique({
          where: {
            matchId_matchCycle_userId: {
              matchId: params.matchId,
              matchCycle: params.matchCycle,
              userId: pred.userId,
            },
          },
        });

        const earliest =
          existingLb && existingLb.earliestPredictionAt < pred.createdAt
            ? existingLb.earliestPredictionAt
            : pred.createdAt;

        await tx.leaderboard.upsert({
          where: {
            matchId_matchCycle_userId: {
              matchId: params.matchId,
              matchCycle: params.matchCycle,
              userId: pred.userId,
            },
          },
          create: {
            matchId: params.matchId,
            matchCycle: params.matchCycle,
            userId: pred.userId,
            totalPoints: outcome.points,
            correctPredictions: outcome.isCorrect ? 1 : 0,
            earliestPredictionAt: earliest,
          },
          update: {
            totalPoints: { increment: outcome.points },
            correctPredictions: { increment: outcome.isCorrect ? 1 : 0 },
            earliestPredictionAt: earliest,
          },
        });
      }

      return scoredCount;
    });
  }
}
