import type { Prisma, PrismaClient } from '@prisma/client';
import type {
  InningsSummaryEntity,
  MatchEntity,
  MatchPlayerEntity,
} from '../../domain/entities/Match';
import { BATTING_LINEUP, BOWLING_ATTACK } from '../../domain/MatchEngine';
import type {
  EnsureMatchDefaults,
  IMatchCommandRepository,
  IOutboxRepository,
  MatchPersistenceResult,
  OutboxEventRecord,
  PersistBallOptions,
  UpsertMatchPlayerInput,
} from '../../domain/repositories/IMatchRepository';
import type { BallApplicationResult } from '../../domain/ScoreCalculator';

/**
 * Prisma-backed CQRS Command repository executing atomic match, ball, sequence, outbox, and prediction-lock mutations.
 */
export class MatchCommandRepository implements IMatchCommandRepository, IOutboxRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async ensureDemoMatch(defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    return this.ensureMatch('demo', defaults);
  }

  async ensureMatch(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    return this.prisma.matches.upsert({
      where: { id: matchId },
      update: {},
      create: {
        id: matchId,
        status: defaults?.status ?? 'LIVE',
        dataSource: defaults?.dataSource ?? 'SIMULATOR',
        scheduledAt: defaults?.scheduledAt ?? null,
        simulatorPaused: defaults?.simulatorPaused ?? false,
        matchCycle: 1,
        innings: 1,
        innings1Runs: 0,
        innings1Wickets: 0,
        runs: 0,
        wickets: 0,
        overNumber: 0,
        ballNumber: 0,
        currentBatsman: defaults?.currentBatsman ?? BATTING_LINEUP[0],
        nonStriker: defaults?.nonStriker ?? BATTING_LINEUP[1],
        currentBowler: defaults?.currentBowler ?? BOWLING_ATTACK[0],
        partnershipRuns: 0,
        partnershipBalls: 0,
        maxOvers: defaults?.maxOvers ?? 20,
        maxWickets: defaults?.maxWickets ?? 10,
      },
    });
  }

  async alignMatchCreasePlayers(
    matchId: string,
    updates: Partial<Pick<MatchEntity, 'currentBatsman' | 'nonStriker' | 'currentBowler'>>,
  ): Promise<MatchEntity> {
    return this.prisma.matches.update({
      where: { id: matchId },
      data: updates,
    });
  }

  async promoteDueUpcomingMatches(now: Date = new Date()): Promise<number> {
    const res = await this.prisma.matches.updateMany({
      where: {
        status: 'UPCOMING',
        scheduledAt: { lte: now },
      },
      data: {
        status: 'LIVE',
      },
    });
    return res.count;
  }

  async setSimulatorPaused(matchId: string, paused: boolean): Promise<MatchEntity> {
    return this.prisma.matches.update({
      where: { id: matchId },
      data: { simulatorPaused: paused },
    });
  }

  async syncMatchPlayers(
    matchId: string,
    players: UpsertMatchPlayerInput[],
  ): Promise<MatchPlayerEntity[]> {
    for (const player of players) {
      await this.prisma.players.upsert({
        where: {
          matchId_teamCode_playerName: {
            matchId,
            teamCode: player.teamCode,
            playerName: player.playerName,
          },
        },
        create: {
          matchId,
          teamCode: player.teamCode,
          teamName: player.teamName,
          playerName: player.playerName,
          role: player.role,
          battingOrder: player.battingOrder,
          isCaptain: Boolean(player.isCaptain),
        },
        update: {
          teamName: player.teamName,
          role: player.role,
          battingOrder: player.battingOrder,
          isCaptain: Boolean(player.isCaptain),
        },
      });
    }

    return this.prisma.players.findMany({
      where: { matchId },
      orderBy: [{ teamCode: 'asc' }, { battingOrder: 'asc' }, { playerName: 'asc' }],
    });
  }

  async updateMatchStatus(
    matchId: string,
    updates: Partial<
      Pick<MatchEntity, 'status' | 'maxOvers' | 'maxWickets' | 'dataSource' | 'scheduledAt'>
    >,
  ): Promise<MatchEntity> {
    return this.prisma.matches.update({
      where: { id: matchId },
      data: updates,
    });
  }

  async resetDemoMatch(): Promise<MatchEntity> {
    return this.resetMatch('demo');
  }

  async resetMatch(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    const existing = await this.ensureMatch(matchId, defaults);
    return this.prisma.matches.update({
      where: { id: matchId },
      data: {
        status: 'LIVE',
        matchCycle: existing.matchCycle + 1,
        innings: 1,
        innings1Runs: 0,
        innings1Wickets: 0,
        runs: 0,
        wickets: 0,
        overNumber: 0,
        ballNumber: 0,
        currentBatsman: defaults?.currentBatsman ?? BATTING_LINEUP[0],
        nonStriker: defaults?.nonStriker ?? BATTING_LINEUP[1],
        currentBowler: defaults?.currentBowler ?? BOWLING_ATTACK[0],
        partnershipRuns: 0,
        partnershipBalls: 0,
      },
    });
  }

  async persistBallAndAdvanceMatch(
    matchId: string,
    computeTransition: (lockedMatch: MatchEntity) => BallApplicationResult,
    options?: PersistBallOptions,
  ): Promise<MatchPersistenceResult> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the match row before reading state so concurrent callers never race or overwrite scores.
      await tx.$queryRaw`SELECT id FROM "Matches" WHERE id = ${matchId} FOR UPDATE`;
      const lockedMatch = await tx.matches.findUniqueOrThrow({ where: { id: matchId } });

      if (options?.sourceEventId) {
        const existingBall = await tx.balls.findUnique({
          where: {
            matchId_sourceEventId: {
              matchId,
              sourceEventId: options.sourceEventId,
            },
          },
        });
        if (existingBall) {
          return {
            ball: existingBall,
            match: lockedMatch,
            transition: computeTransition(lockedMatch),
            idempotentReplay: true,
          };
        }
      }

      if (options?.sourceTimestamp && options?.rejectOutOfOrder) {
        const latestWithTs = await tx.balls.findFirst({
          where: { matchId, sourceTimestamp: { not: null } },
          orderBy: [{ sourceTimestamp: 'desc' }, { seq: 'desc' }],
        });
        if (
          latestWithTs?.sourceTimestamp &&
          latestWithTs.sourceTimestamp.getTime() > options.sourceTimestamp.getTime()
        ) {
          return {
            ball: latestWithTs,
            match: lockedMatch,
            transition: computeTransition(lockedMatch),
            idempotentReplay: true,
            outOfOrderRejected: true,
          };
        }
      }

      const transition = computeTransition(lockedMatch);

      // Sequence `seq` is generated atomically by PostgreSQL sequence `balls_seq_seq` across all matches.
      const ball = await tx.balls.create({
        data: {
          matchId,
          matchCycle: transition.recordedBall.matchCycle,
          sourceEventId: transition.recordedBall.sourceEventId ?? null,
          sourceTimestamp: transition.recordedBall.sourceTimestamp ?? null,
          innings: transition.recordedBall.innings,
          over: transition.recordedBall.over,
          ball: transition.recordedBall.ball,
          runs: transition.recordedBall.runsOffBat,
          extras: transition.recordedBall.extras,
          extraType: transition.recordedBall.extraType,
          isLegalDelivery: transition.recordedBall.isLegalDelivery,
          wicket: transition.recordedBall.wicket,
          dismissalType: transition.recordedBall.dismissalType,
          batsmanName: transition.recordedBall.batsmanName,
          bowlerName: transition.recordedBall.bowlerName,
          scoreRuns: transition.recordedBall.scoreRuns,
          scoreWickets: transition.recordedBall.scoreWickets,
        },
      });

      const batterIsOut =
        transition.recordedBall.wicket &&
        transition.recordedBall.outBatterName === transition.recordedBall.batsmanName;

      await tx.playerStats.upsert({
        where: {
          matchId_matchCycle_innings_playerName: {
            matchId,
            matchCycle: transition.recordedBall.matchCycle,
            innings: transition.recordedBall.innings,
            playerName: transition.recordedBall.batsmanName,
          },
        },
        create: {
          matchId,
          matchCycle: transition.recordedBall.matchCycle,
          innings: transition.recordedBall.innings,
          playerName: transition.recordedBall.batsmanName,
          runs: transition.recordedBall.runsOffBat,
          balls: transition.recordedBall.batsmanFacedBall ? 1 : 0,
          fours: transition.recordedBall.runsOffBat === 4 ? 1 : 0,
          sixes: transition.recordedBall.runsOffBat === 6 ? 1 : 0,
          isOut: batterIsOut,
        },
        update: {
          runs: { increment: transition.recordedBall.runsOffBat },
          balls: { increment: transition.recordedBall.batsmanFacedBall ? 1 : 0 },
          fours: { increment: transition.recordedBall.runsOffBat === 4 ? 1 : 0 },
          sixes: { increment: transition.recordedBall.runsOffBat === 6 ? 1 : 0 },
          isOut: batterIsOut ? true : undefined,
        },
      });

      if (
        transition.recordedBall.wicket &&
        transition.recordedBall.outBatterName &&
        transition.recordedBall.outBatterName !== transition.recordedBall.batsmanName
      ) {
        await tx.playerStats.upsert({
          where: {
            matchId_matchCycle_innings_playerName: {
              matchId,
              matchCycle: transition.recordedBall.matchCycle,
              innings: transition.recordedBall.innings,
              playerName: transition.recordedBall.outBatterName,
            },
          },
          create: {
            matchId,
            matchCycle: transition.recordedBall.matchCycle,
            innings: transition.recordedBall.innings,
            playerName: transition.recordedBall.outBatterName,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            isOut: true,
          },
          update: {
            isOut: true,
          },
        });
      }

      await tx.bowlerStats.upsert({
        where: {
          matchId_matchCycle_innings_bowlerName: {
            matchId,
            matchCycle: transition.recordedBall.matchCycle,
            innings: transition.recordedBall.innings,
            bowlerName: transition.recordedBall.bowlerName,
          },
        },
        create: {
          matchId,
          matchCycle: transition.recordedBall.matchCycle,
          innings: transition.recordedBall.innings,
          bowlerName: transition.recordedBall.bowlerName,
          legalBalls: transition.recordedBall.isLegalDelivery ? 1 : 0,
          runsConceded: transition.recordedBall.bowlerRunsConceded,
          wickets: transition.recordedBall.bowlerCreditedWicket ? 1 : 0,
        },
        update: {
          legalBalls: { increment: transition.recordedBall.isLegalDelivery ? 1 : 0 },
          runsConceded: { increment: transition.recordedBall.bowlerRunsConceded },
          wickets: { increment: transition.recordedBall.bowlerCreditedWicket ? 1 : 0 },
        },
      });

      // Atomically lock OPEN predictions when the first legal ball of the over is bowled.
      if (transition.isOverFirstBall) {
        await tx.predictions.updateMany({
          where: {
            matchId,
            matchCycle: transition.recordedBall.matchCycle,
            innings: transition.recordedBall.innings,
            overNumber: transition.recordedBall.over,
            status: 'OPEN',
          },
          data: {
            status: 'LOCKED',
            lockedAt: new Date(),
          },
        });
      }

      const match = await tx.matches.update({
        where: { id: matchId },
        data: transition.nextMatchState,
      });

      let overRuns: number | undefined;
      if (transition.isOverComplete || transition.inningsEnded) {
        const agg = await tx.balls.aggregate({
          where: {
            matchId,
            matchCycle: transition.recordedBall.matchCycle,
            innings: transition.recordedBall.innings,
            over: transition.completedOverNumber,
          },
          _sum: { runs: true, extras: true },
        });
        overRuns = (agg._sum.runs ?? 0) + (agg._sum.extras ?? 0);
      }

      if (options?.buildOutboxEvents) {
        const outboxItems = options.buildOutboxEvents({
          ball,
          match,
          transition,
          overRuns,
        });
        if (outboxItems.length > 0) {
          await tx.outboxEvents.createMany({
            data: outboxItems.map((item) => ({
              eventName: item.eventName,
              payload: item.payload as Prisma.InputJsonValue,
            })),
          });
        }
      }

      return { ball, match, transition, overRuns };
    });
  }

  async listPendingOutboxEvents(limit = 50): Promise<OutboxEventRecord[]> {
    const now = new Date();
    const rows = await this.prisma.outboxEvents.findMany({
      where: {
        processedAt: null,
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => ({
      ...row,
      payload: (row.payload ?? {}) as Record<string, unknown>,
    }));
  }

  /**
   * Atomically claims unclaimed pending outbox rows across replicas via PostgreSQL FOR UPDATE SKIP LOCKED.
   */
  async claimPendingOutboxEvents(
    workerId: string,
    limit = 50,
    leaseMs = 30000,
  ): Promise<OutboxEventRecord[]> {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          eventName: string;
          payload: Prisma.JsonValue;
          attempts: number;
          lastError: string | null;
          lockedBy: string | null;
          lockedUntil: Date | null;
          processedAt: Date | null;
          createdAt: Date;
        }>
      >`
        WITH cte AS (
          SELECT "id"
          FROM "OutboxEvents"
          WHERE "processedAt" IS NULL
            AND ("lockedUntil" IS NULL OR "lockedUntil" < ${now})
          ORDER BY "createdAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvents" o
        SET "lockedBy" = ${workerId},
            "lockedUntil" = ${leaseUntil}
        FROM cte
        WHERE o."id" = cte."id"
        RETURNING o."id", o."eventName", o."payload", o."attempts", o."lastError", o."lockedBy", o."lockedUntil", o."processedAt", o."createdAt"
      `;
      return rows.map((row) => ({
        ...row,
        payload: (row.payload ?? {}) as Record<string, unknown>,
      }));
    });
  }

  async markOutboxProcessed(id: string): Promise<void> {
    await this.prisma.outboxEvents.update({
      where: { id },
      data: { processedAt: new Date(), lastError: null, lockedBy: null, lockedUntil: null },
    });
  }

  async markOutboxFailed(id: string, errorMessage: string): Promise<void> {
    await this.prisma.outboxEvents.update({
      where: { id },
      data: {
        attempts: { increment: 1 },
        lastError: errorMessage.slice(0, 500),
        lockedBy: null,
        lockedUntil: null,
      },
    });
  }

  async saveInningsSummary(input: {
    matchId: string;
    matchCycle: number;
    innings: number;
    highlights: string[];
    summaryText: string;
    aiVersion?: string;
  }): Promise<InningsSummaryEntity> {
    const row = await this.prisma.inningsSummaries.upsert({
      where: {
        matchId_matchCycle_innings: {
          matchId: input.matchId,
          matchCycle: input.matchCycle,
          innings: input.innings,
        },
      },
      create: {
        matchId: input.matchId,
        matchCycle: input.matchCycle,
        innings: input.innings,
        highlights: input.highlights,
        summaryText: input.summaryText,
        aiVersion: input.aiVersion ?? null,
      },
      update: {
        highlights: input.highlights,
        summaryText: input.summaryText,
        aiVersion: input.aiVersion ?? null,
      },
    });

    return {
      ...row,
      highlights: Array.isArray(row.highlights)
        ? row.highlights.filter((item): item is string => typeof item === 'string')
        : [],
    };
  }
}
