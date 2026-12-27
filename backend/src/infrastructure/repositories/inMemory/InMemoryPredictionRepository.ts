import { randomUUID } from 'node:crypto';
import type { MatchEntity } from '../../../domain/entities/Match';
import type {
  LeaderboardEntryEntity,
  PredictionBucket,
  PredictionEntity,
} from '../../../domain/entities/Prediction';
import { LeaderboardCalculator } from '../../../domain/LeaderboardCalculator';
import type {
  AtomicScoreParams,
  CreatePredictionInput,
  ILeaderboardCommandRepository,
  ILeaderboardQueryRepository,
  IPredictionCommandRepository,
  IPredictionQueryRepository,
} from '../../../domain/repositories/IPredictionRepository';
import type { IUserQueryRepository } from '../../../domain/repositories/IUserRepository';
import { ConflictError, LockedError, NotFoundError } from '../../../shared/errors/AppError';
import type { InMemoryMatchRepository } from './InMemoryMatchRepository';

/**
 * In-memory CQRS repository for predictions and leaderboard ranking in test suites.
 */
export class InMemoryPredictionRepository
  implements
    IPredictionQueryRepository,
    IPredictionCommandRepository,
    ILeaderboardQueryRepository,
    ILeaderboardCommandRepository
{
  private readonly predictions = new Map<string, PredictionEntity>();
  private readonly uniqueKeys = new Set<string>();
  private readonly leaderboard = new Map<string, LeaderboardEntryEntity>();
  private readonly calculator = new LeaderboardCalculator();

  constructor(
    private readonly userQueryRepo?: IUserQueryRepository,
    private readonly matchRepo?: InMemoryMatchRepository,
  ) {}

  private buildUniqueKey(params: {
    userId: string;
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): string {
    return `${params.userId}:${params.matchId}:${params.matchCycle}:${params.innings}:${params.overNumber}`;
  }

  async findExisting(params: {
    userId: string;
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity | null> {
    const key = this.buildUniqueKey(params);
    for (const p of this.predictions.values()) {
      if (this.buildUniqueKey(p) === key) {
        return { ...p };
      }
    }
    return null;
  }

  async listByUser(
    userId: string,
    matchId: string,
    matchCycle: number,
  ): Promise<PredictionEntity[]> {
    return Array.from(this.predictions.values())
      .filter((p) => p.userId === userId && p.matchId === matchId && p.matchCycle === matchCycle)
      .sort((a, b) => a.innings - b.innings || a.overNumber - b.overNumber)
      .map((p) => ({ ...p }));
  }

  async listAllByUser(userId: string, limit = 200): Promise<PredictionEntity[]> {
    return Array.from(this.predictions.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((p) => ({ ...p }));
  }

  async listByOverForScoring(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<PredictionEntity[]> {
    return Array.from(this.predictions.values())
      .filter(
        (p) =>
          p.matchId === params.matchId &&
          p.matchCycle === params.matchCycle &&
          p.innings === params.innings &&
          p.overNumber === params.overNumber &&
          (p.status === 'OPEN' || p.status === 'LOCKED'),
      )
      .map((p) => ({ ...p }));
  }

  async getBucketDistribution(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<Record<PredictionBucket, number>> {
    const counts: Record<PredictionBucket, number> = { '0-5': 0, '6-10': 0, '11+': 0 };
    for (const p of this.predictions.values()) {
      if (
        p.matchId === params.matchId &&
        p.matchCycle === params.matchCycle &&
        p.innings === params.innings &&
        p.overNumber === params.overNumber
      ) {
        counts[p.bucket] += 1;
      }
    }
    return counts;
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionEntity> {
    const key = this.buildUniqueKey(input);
    if (this.uniqueKeys.has(key)) {
      throw new ConflictError('Already predicted for this over');
    }
    this.uniqueKeys.add(key);

    const entity: PredictionEntity = {
      id: randomUUID(),
      userId: input.userId,
      matchId: input.matchId,
      matchCycle: input.matchCycle,
      innings: input.innings,
      overNumber: input.overNumber,
      bucket: input.bucket,
      status: 'OPEN',
      points: 0,
      createdAt: new Date(),
      lockedAt: null,
      scoredAt: null,
    };
    this.predictions.set(entity.id, entity);
    return { ...entity };
  }

  async createPredictionIfOpen(
    input: {
      userId: string;
      matchId: string;
      overNumber: number;
      bucket: PredictionBucket;
      fallbackMatch?: MatchEntity;
    },
    isOpen: (lockedMatch: MatchEntity) => boolean,
  ): Promise<PredictionEntity> {
    const execute = async () => {
      const lockedMatch = this.matchRepo
        ? await this.matchRepo.findById(input.matchId)
        : (input.fallbackMatch ?? null);
      if (!lockedMatch) {
        throw new NotFoundError(`Match ${input.matchId} not found`);
      }
      if (!isOpen(lockedMatch)) {
        throw new LockedError('Prediction Locked');
      }
      return this.createPrediction({
        userId: input.userId,
        matchId: lockedMatch.id,
        matchCycle: lockedMatch.matchCycle,
        innings: lockedMatch.innings,
        overNumber: input.overNumber,
        bucket: input.bucket,
      });
    };

    if (this.matchRepo) {
      return this.matchRepo.runWithMatchLock(input.matchId, execute);
    }
    return execute();
  }

  async lockOpenPredictions(params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }): Promise<number> {
    let count = 0;
    const now = new Date();
    for (const p of this.predictions.values()) {
      if (
        p.matchId === params.matchId &&
        p.matchCycle === params.matchCycle &&
        p.innings === params.innings &&
        p.overNumber === params.overNumber &&
        p.status === 'OPEN'
      ) {
        p.status = 'LOCKED';
        p.lockedAt = now;
        count += 1;
      }
    }
    return count;
  }

  async markPredictionScored(id: string, points: number): Promise<PredictionEntity> {
    const existing = this.predictions.get(id);
    if (!existing) {
      throw new Error(`Prediction ${id} not found`);
    }
    existing.status = 'SCORED';
    existing.points = points;
    existing.scoredAt = new Date();
    return { ...existing };
  }

  async scoreOverAtomically(params: AtomicScoreParams): Promise<number> {
    let count = 0;
    const now = new Date();
    for (const pred of this.predictions.values()) {
      if (
        pred.matchId !== params.matchId ||
        pred.matchCycle !== params.matchCycle ||
        pred.innings !== params.innings ||
        pred.overNumber !== params.overNumber ||
        pred.status === 'SCORED'
      ) {
        continue;
      }
      const outcome = params.scoreFn(pred.bucket, params.overRuns);
      pred.status = 'SCORED';
      pred.points = outcome.points;
      pred.scoredAt = now;
      count += 1;

      await this.recordScoredPrediction({
        matchId: params.matchId,
        matchCycle: params.matchCycle,
        userId: pred.userId,
        pointsEarned: outcome.points,
        isCorrect: outcome.isCorrect,
        predictionCreatedAt: pred.createdAt,
      });
    }
    return count;
  }

  async getTopEntries(
    matchId: string,
    matchCycle: number,
    limit = 20,
  ): Promise<LeaderboardEntryEntity[]> {
    const items = Array.from(this.leaderboard.values()).filter(
      (entry) => entry.matchId === matchId && entry.matchCycle === matchCycle,
    );
    return this.calculator
      .sortEntries(items)
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  async recordScoredPrediction(params: {
    matchId: string;
    matchCycle: number;
    userId: string;
    pointsEarned: number;
    isCorrect: boolean;
    predictionCreatedAt: Date;
  }): Promise<LeaderboardEntryEntity> {
    const key = `${params.matchId}:${params.matchCycle}:${params.userId}`;
    const existing = this.leaderboard.get(key);
    const user = this.userQueryRepo ? await this.userQueryRepo.findById(params.userId) : null;

    const earliestPredictionAt =
      existing && existing.earliestPredictionAt < params.predictionCreatedAt
        ? existing.earliestPredictionAt
        : params.predictionCreatedAt;

    const updated: LeaderboardEntryEntity = {
      id: existing?.id ?? randomUUID(),
      matchId: params.matchId,
      matchCycle: params.matchCycle,
      userId: params.userId,
      userName: existing?.userName ?? user?.name ?? 'Fan',
      totalPoints: (existing?.totalPoints ?? 0) + params.pointsEarned,
      correctPredictions: (existing?.correctPredictions ?? 0) + (params.isCorrect ? 1 : 0),
      earliestPredictionAt,
      updatedAt: new Date(),
    };
    this.leaderboard.set(key, updated);
    return { ...updated };
  }
}
