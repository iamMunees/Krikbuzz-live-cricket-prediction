import type { PrismaClient } from '@prisma/client';
import type { BallEntity } from '../../domain/entities/Match';
import type { IBallQueryRepository } from '../../domain/repositories/IMatchRepository';

/**
 * Prisma-backed CQRS Query repository for ball history and WebSocket replay queries.
 */
export class BallQueryRepository implements IBallQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallEntity[]> {
    return this.prisma.balls.findMany({
      where: { matchId, seq: { gt: sinceSeq } },
      orderBy: { seq: 'asc' },
      take: limit,
    });
  }

  async getLatestBalls(matchId: string, limit = 30): Promise<BallEntity[]> {
    const rows = await this.prisma.balls.findMany({
      where: { matchId },
      orderBy: { seq: 'desc' },
      take: limit,
    });
    return rows.reverse();
  }

  async getOverRuns(
    matchId: string,
    matchCycle: number,
    innings: number,
    overNumber: number,
  ): Promise<number> {
    const agg = await this.prisma.balls.aggregate({
      where: { matchId, matchCycle, innings, over: overNumber },
      _sum: { runs: true, extras: true },
    });
    return (agg._sum.runs ?? 0) + (agg._sum.extras ?? 0);
  }

  async getLatestSeq(matchId: string): Promise<number> {
    const agg = await this.prisma.balls.aggregate({
      where: { matchId },
      _max: { seq: true },
    });
    return agg._max.seq ?? 0;
  }
}
