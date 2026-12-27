import type { PrismaClient } from '@prisma/client';
import type {
  BowlerStatsEntity,
  InningsSummaryEntity,
  MatchEntity,
  MatchPlayerEntity,
  PlayerStatsEntity,
} from '../../domain/entities/Match';
import type { IMatchQueryRepository } from '../../domain/repositories/IMatchRepository';

/**
 * Prisma-backed CQRS Query repository for reading matches, player/bowler stats, and summaries.
 */
export class MatchQueryRepository implements IMatchQueryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findById(matchId: string): Promise<MatchEntity | null> {
    return this.prisma.matches.findUnique({ where: { id: matchId } });
  }

  async listAll(): Promise<MatchEntity[]> {
    return this.prisma.matches.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  async getMatchPlayers(matchId: string): Promise<MatchPlayerEntity[]> {
    return this.prisma.players.findMany({
      where: { matchId },
      orderBy: [{ teamCode: 'asc' }, { battingOrder: 'asc' }, { playerName: 'asc' }],
    });
  }

  async getPlayerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<PlayerStatsEntity[]> {
    return this.prisma.playerStats.findMany({
      where: { matchId, matchCycle, innings },
      orderBy: [{ runs: 'desc' }, { balls: 'asc' }],
    });
  }

  async getBowlerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<BowlerStatsEntity[]> {
    return this.prisma.bowlerStats.findMany({
      where: { matchId, matchCycle, innings },
      orderBy: [{ wickets: 'desc' }, { runsConceded: 'asc' }],
    });
  }

  async getInningsSummaries(matchId: string, matchCycle: number): Promise<InningsSummaryEntity[]> {
    const rows = await this.prisma.inningsSummaries.findMany({
      where: { matchId, matchCycle },
      orderBy: { innings: 'asc' },
    });

    return rows.map((row) => ({
      ...row,
      highlights: Array.isArray(row.highlights)
        ? row.highlights.filter((item): item is string => typeof item === 'string')
        : [],
    }));
  }
}
