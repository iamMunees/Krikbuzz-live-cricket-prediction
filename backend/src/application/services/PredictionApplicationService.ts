import type {
  LeaderboardEntryEntity,
  PredictionBucket,
  PredictionEntity,
} from '../../domain/entities/Prediction';
import { PredictionEngine } from '../../domain/PredictionEngine';
import type { IMatchQueryRepository } from '../../domain/repositories/IMatchRepository';
import type {
  ILeaderboardCommandRepository,
  ILeaderboardQueryRepository,
  IPredictionCommandRepository,
  IPredictionQueryRepository,
} from '../../domain/repositories/IPredictionRepository';
import type { EventBus } from '../../infrastructure/events/EventBus';
import {
  ConflictError,
  LockedError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors/AppError';

/**
 * Application service orchestrating prediction submission, atomic locking, over scoring, and leaderboard caching.
 */
export class PredictionApplicationService {
  private readonly engine = new PredictionEngine();
  private readonly leaderboardCache = new Map<
    string,
    { expiresAt: number; entries: LeaderboardEntryEntity[] }
  >();

  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly predictionQueryRepo: IPredictionQueryRepository,
    private readonly predictionCommandRepo: IPredictionCommandRepository,
    private readonly leaderboardQueryRepo: ILeaderboardQueryRepository,
    private readonly leaderboardCommandRepo: ILeaderboardCommandRepository,
    private readonly eventBus: EventBus,
  ) {}

  async submitPrediction(input: {
    userId: string;
    matchId: string;
    overNumber: number;
    bucket: PredictionBucket;
  }): Promise<PredictionEntity> {
    const match = await this.matchQueryRepo.findById(input.matchId);
    if (!match) {
      throw new NotFoundError(`Match ${input.matchId} not found`);
    }

    if (input.overNumber < 0 || input.overNumber >= match.maxOvers) {
      throw new ValidationError(`Invalid overNumber: must be between 0 and ${match.maxOvers - 1}`);
    }

    // Acquire the match lock atomically in the DB transaction so prediction acceptance never races with Ball 1.
    const created = this.predictionCommandRepo.createPredictionIfOpen
      ? await this.predictionCommandRepo.createPredictionIfOpen(
          { ...input, fallbackMatch: match },
          (lockedMatch) => this.engine.isOverOpenForPrediction(lockedMatch, input.overNumber),
        )
      : await (async () => {
          if (!this.engine.isOverOpenForPrediction(match, input.overNumber)) {
            throw new LockedError('Prediction Locked');
          }
          const existing = await this.predictionQueryRepo.findExisting({
            userId: input.userId,
            matchId: match.id,
            matchCycle: match.matchCycle,
            innings: match.innings,
            overNumber: input.overNumber,
          });
          if (existing) {
            throw new ConflictError('Already predicted for this over');
          }
          return this.predictionCommandRepo.createPrediction({
            userId: input.userId,
            matchId: match.id,
            matchCycle: match.matchCycle,
            innings: match.innings,
            overNumber: input.overNumber,
            bucket: input.bucket,
          });
        })();

    const dist = await this.computeDistribution(
      created.matchId,
      created.matchCycle,
      created.innings,
      input.overNumber,
    );
    await this.eventBus.publish('PredictionDistributionUpdated', {
      matchId: created.matchId,
      ...dist,
    });

    return created;
  }

  async getDistribution(matchId: string, overNumber?: number) {
    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Match ${matchId} not found`);
    }
    const targetOver =
      overNumber ?? (match.ballNumber === 0 ? match.overNumber : match.overNumber + 1);
    return this.computeDistribution(match.id, match.matchCycle, match.innings, targetOver);
  }

  private async computeDistribution(
    matchId: string,
    matchCycle: number,
    innings: number,
    overNumber: number,
  ) {
    const counts = await this.predictionQueryRepo.getBucketDistribution({
      matchId,
      matchCycle,
      innings,
      overNumber,
    });
    const total = counts['0-5'] + counts['6-10'] + counts['11+'];
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return {
      overNumber,
      total,
      counts,
      percentages: {
        '0-5': pct(counts['0-5']),
        '6-10': pct(counts['6-10']),
        '11+': pct(counts['11+']),
      },
    };
  }

  async getUserPredictions(userId: string, matchId: string): Promise<PredictionEntity[]> {
    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Match ${matchId} not found`);
    }
    return this.predictionQueryRepo.listByUser(userId, match.id, match.matchCycle);
  }

  async getLeaderboard(matchId: string, limit = 20): Promise<LeaderboardEntryEntity[]> {
    const match = await this.matchQueryRepo.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Match ${matchId} not found`);
    }

    const cacheKey = `${match.id}:${match.matchCycle}:${limit}`;
    const cached = this.leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.entries;
    }

    const entries = await this.leaderboardQueryRepo.getTopEntries(
      match.id,
      match.matchCycle,
      limit,
    );
    this.leaderboardCache.set(cacheKey, {
      entries,
      expiresAt: Date.now() + 5000,
    });
    return entries;
  }

  invalidateLeaderboardCache(): void {
    this.leaderboardCache.clear();
  }

  registerEventHandlers(): void {
    this.eventBus.subscribeFanout('LeaderboardUpdated', () => {
      this.invalidateLeaderboardCache();
    });
    this.eventBus.subscribeFanout('MatchRestarted', () => {
      this.invalidateLeaderboardCache();
    });

    this.eventBus.subscribe('BallCreated', async (event) => {
      if (event.isOverFirstBall) {
        await this.predictionCommandRepo.lockOpenPredictions({
          matchId: event.matchId,
          matchCycle: event.matchCycle,
          innings: event.innings,
          overNumber: event.over,
        });
      }
    });

    this.eventBus.subscribe('OverFinished', async (event) => {
      let scoredCount = 0;

      if (this.predictionCommandRepo.scoreOverAtomically) {
        scoredCount = await this.predictionCommandRepo.scoreOverAtomically({
          matchId: event.matchId,
          matchCycle: event.matchCycle,
          innings: event.innings,
          overNumber: event.overNumber,
          overRuns: event.overRuns,
          scoreFn: (bucket, overRuns) => this.engine.scorePrediction(bucket, overRuns),
        });
      } else {
        const pending = await this.predictionQueryRepo.listByOverForScoring({
          matchId: event.matchId,
          matchCycle: event.matchCycle,
          innings: event.innings,
          overNumber: event.overNumber,
        });

        for (const pred of pending) {
          if (pred.status === 'SCORED') continue;
          const outcome = this.engine.scorePrediction(pred.bucket, event.overRuns);
          await this.predictionCommandRepo.markPredictionScored(pred.id, outcome.points);
          await this.leaderboardCommandRepo.recordScoredPrediction({
            matchId: event.matchId,
            matchCycle: event.matchCycle,
            userId: pred.userId,
            pointsEarned: outcome.points,
            isCorrect: outcome.isCorrect,
            predictionCreatedAt: pred.createdAt,
          });
          scoredCount += 1;
        }
      }

      if (scoredCount === 0) {
        return;
      }

      this.invalidateLeaderboardCache();
      const top = await this.leaderboardQueryRepo.getTopEntries(
        event.matchId,
        event.matchCycle,
        20,
      );

      await this.eventBus.publish('LeaderboardUpdated', {
        matchId: event.matchId,
        matchCycle: event.matchCycle,
        top: top.map((entry) => ({
          userId: entry.userId,
          userName: entry.userName ?? 'Fan',
          totalPoints: entry.totalPoints,
          correctPredictions: entry.correctPredictions,
        })),
      });
    });
  }
}
