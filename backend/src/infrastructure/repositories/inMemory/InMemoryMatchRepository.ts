import { randomUUID } from 'node:crypto';
import type {
  BallEntity,
  BowlerStatsEntity,
  InningsSummaryEntity,
  MatchEntity,
  MatchPlayerEntity,
  PlayerStatsEntity,
} from '../../../domain/entities/Match';
import { BATTING_LINEUP, BOWLING_ATTACK } from '../../../domain/MatchEngine';
import type {
  EnsureMatchDefaults,
  IBallCommandRepository,
  IBallQueryRepository,
  IMatchCommandRepository,
  IMatchQueryRepository,
  IOutboxRepository,
  MatchPersistenceResult,
  OutboxEventRecord,
  PersistBallOptions,
  UpsertMatchPlayerInput,
} from '../../../domain/repositories/IMatchRepository';
import type { BallApplicationResult } from '../../../domain/ScoreCalculator';

/**
 * In-memory CQRS Match, Ball & Outbox repository mirroring PostgreSQL transactional/lock semantics for tests.
 */
export class InMemoryMatchRepository
  implements
    IMatchQueryRepository,
    IMatchCommandRepository,
    IOutboxRepository,
    IBallQueryRepository,
    IBallCommandRepository
{
  private readonly matches = new Map<string, MatchEntity>();
  private readonly matchPlayers = new Map<string, MatchPlayerEntity[]>();
  private readonly balls: BallEntity[] = [];
  private readonly playerStats = new Map<string, PlayerStatsEntity>();
  private readonly bowlerStats = new Map<string, BowlerStatsEntity>();
  private readonly summaries = new Map<string, InningsSummaryEntity>();
  private readonly outbox: OutboxEventRecord[] = [];
  private readonly matchLocks = new Map<string, Promise<void>>();
  private nextSeq = 1;
  private onFirstBallLock?: (params: {
    matchId: string;
    matchCycle: number;
    innings: number;
    overNumber: number;
  }) => void;

  setFirstBallLockHook(
    hook: (params: {
      matchId: string;
      matchCycle: number;
      innings: number;
      overNumber: number;
    }) => void,
  ): void {
    this.onFirstBallLock = hook;
  }

  async runWithMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.matchLocks.get(matchId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => gate);
    this.matchLocks.set(matchId, chained);

    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async findById(matchId: string): Promise<MatchEntity | null> {
    const m = this.matches.get(matchId);
    return m ? { ...m } : null;
  }

  async listAll(): Promise<MatchEntity[]> {
    return Array.from(this.matches.values()).map((m) => ({ ...m }));
  }

  async ensureDemoMatch(defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    return this.ensureMatch('demo', defaults);
  }

  async ensureMatch(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    const existing = this.matches.get(matchId);
    if (existing) return { ...existing };

    const created: MatchEntity = {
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
      updatedAt: new Date(),
    };
    this.matches.set(matchId, created);
    return { ...created };
  }

  async syncMatchPlayers(
    matchId: string,
    players: UpsertMatchPlayerInput[],
  ): Promise<MatchPlayerEntity[]> {
    const list: MatchPlayerEntity[] = players.map((p) => ({
      id: randomUUID(),
      matchId,
      teamCode: p.teamCode,
      teamName: p.teamName,
      playerName: p.playerName,
      role: p.role,
      battingOrder: p.battingOrder,
      isCaptain: Boolean(p.isCaptain),
    }));
    this.matchPlayers.set(matchId, list);
    return list.map((p) => ({ ...p }));
  }

  async getMatchPlayers(matchId: string): Promise<MatchPlayerEntity[]> {
    return (this.matchPlayers.get(matchId) ?? []).map((p) => ({ ...p }));
  }

  async alignMatchCreasePlayers(
    matchId: string,
    updates: Partial<Pick<MatchEntity, 'currentBatsman' | 'nonStriker' | 'currentBowler'>>,
  ): Promise<MatchEntity> {
    const match = this.matches.get(matchId);
    if (!match) {
      throw new Error(`Match ${matchId} not found`);
    }
    const updated: MatchEntity = { ...match, ...updates, updatedAt: new Date() };
    this.matches.set(matchId, updated);
    return { ...updated };
  }

  async promoteDueUpcomingMatches(now: Date = new Date()): Promise<number> {
    let promoted = 0;
    for (const [id, m] of this.matches.entries()) {
      if (m.status === 'UPCOMING' && m.scheduledAt && m.scheduledAt.getTime() <= now.getTime()) {
        this.matches.set(id, { ...m, status: 'LIVE', updatedAt: new Date() });
        promoted += 1;
      }
    }
    return promoted;
  }

  async setSimulatorPaused(matchId: string, paused: boolean): Promise<MatchEntity> {
    const match = this.matches.get(matchId);
    if (!match) throw new Error(`Match ${matchId} not found`);
    const updated: MatchEntity = { ...match, simulatorPaused: paused, updatedAt: new Date() };
    this.matches.set(matchId, updated);
    return { ...updated };
  }

  async updateMatchStatus(
    matchId: string,
    updates: Partial<
      Pick<MatchEntity, 'status' | 'maxOvers' | 'maxWickets' | 'dataSource' | 'scheduledAt'>
    >,
  ): Promise<MatchEntity> {
    const match = this.matches.get(matchId);
    if (!match) {
      throw new Error(`Match ${matchId} not found`);
    }
    const updated: MatchEntity = { ...match, ...updates, updatedAt: new Date() };
    this.matches.set(matchId, updated);
    return { ...updated };
  }

  async resetDemoMatch(): Promise<MatchEntity> {
    return this.resetMatch('demo');
  }

  async resetMatch(matchId: string, defaults?: EnsureMatchDefaults): Promise<MatchEntity> {
    const current = await this.ensureMatch(matchId, defaults);
    const reset: MatchEntity = {
      ...current,
      status: 'LIVE',
      matchCycle: current.matchCycle + 1,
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
      updatedAt: new Date(),
    };
    this.matches.set(matchId, reset);
    return { ...reset };
  }

  async persistBallAndAdvanceMatch(
    matchId: string,
    computeTransition: (lockedMatch: MatchEntity) => BallApplicationResult,
    options?: PersistBallOptions,
  ): Promise<MatchPersistenceResult> {
    return this.runWithMatchLock(matchId, async () => {
      const lockedMatch = this.matches.get(matchId);
      if (!lockedMatch) {
        throw new Error(`Match ${matchId} not found`);
      }

      if (options?.sourceEventId) {
        const existing = this.balls.find(
          (b) => b.matchId === matchId && b.sourceEventId === options.sourceEventId,
        );
        if (existing) {
          return {
            ball: { ...existing },
            match: { ...lockedMatch },
            transition: computeTransition({ ...lockedMatch }),
            idempotentReplay: true,
          };
        }
      }

      if (options?.sourceTimestamp && options?.rejectOutOfOrder) {
        const latestWithTs = [...this.balls]
          .filter((b) => b.matchId === matchId && b.sourceTimestamp)
          .sort(
            (a, b) =>
              (b.sourceTimestamp?.getTime() ?? 0) - (a.sourceTimestamp?.getTime() ?? 0) ||
              b.seq - a.seq,
          )[0];
        if (
          latestWithTs?.sourceTimestamp &&
          latestWithTs.sourceTimestamp.getTime() > options.sourceTimestamp.getTime()
        ) {
          return {
            ball: { ...latestWithTs },
            match: { ...lockedMatch },
            transition: computeTransition({ ...lockedMatch }),
            idempotentReplay: true,
            outOfOrderRejected: true,
          };
        }
      }

      const transition = computeTransition({ ...lockedMatch });

      const ball: BallEntity = {
        id: randomUUID(),
        matchId,
        matchCycle: transition.recordedBall.matchCycle,
        seq: this.nextSeq++,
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
        commentary: null,
        aiVersion: null,
        timestamp: new Date(),
      };
      this.balls.push(ball);

      const batterIsOut =
        transition.recordedBall.wicket &&
        transition.recordedBall.outBatterName === transition.recordedBall.batsmanName;
      const pKey = `${matchId}:${ball.matchCycle}:${ball.innings}:${transition.recordedBall.batsmanName}`;
      const prevP = this.playerStats.get(pKey);
      this.playerStats.set(pKey, {
        id: prevP?.id ?? randomUUID(),
        matchId,
        matchCycle: ball.matchCycle,
        innings: ball.innings,
        playerName: transition.recordedBall.batsmanName,
        runs: (prevP?.runs ?? 0) + transition.recordedBall.runsOffBat,
        balls: (prevP?.balls ?? 0) + (transition.recordedBall.batsmanFacedBall ? 1 : 0),
        fours: (prevP?.fours ?? 0) + (transition.recordedBall.runsOffBat === 4 ? 1 : 0),
        sixes: (prevP?.sixes ?? 0) + (transition.recordedBall.runsOffBat === 6 ? 1 : 0),
        isOut: (prevP?.isOut ?? false) || batterIsOut,
        updatedAt: new Date(),
      });

      if (
        transition.recordedBall.wicket &&
        transition.recordedBall.outBatterName &&
        transition.recordedBall.outBatterName !== transition.recordedBall.batsmanName
      ) {
        const outKey = `${matchId}:${ball.matchCycle}:${ball.innings}:${transition.recordedBall.outBatterName}`;
        const prevOut = this.playerStats.get(outKey);
        this.playerStats.set(outKey, {
          id: prevOut?.id ?? randomUUID(),
          matchId,
          matchCycle: ball.matchCycle,
          innings: ball.innings,
          playerName: transition.recordedBall.outBatterName,
          runs: prevOut?.runs ?? 0,
          balls: prevOut?.balls ?? 0,
          fours: prevOut?.fours ?? 0,
          sixes: prevOut?.sixes ?? 0,
          isOut: true,
          updatedAt: new Date(),
        });
      }

      const bKey = `${matchId}:${ball.matchCycle}:${ball.innings}:${transition.recordedBall.bowlerName}`;
      const prevB = this.bowlerStats.get(bKey);
      this.bowlerStats.set(bKey, {
        id: prevB?.id ?? randomUUID(),
        matchId,
        matchCycle: ball.matchCycle,
        innings: ball.innings,
        bowlerName: transition.recordedBall.bowlerName,
        legalBalls: (prevB?.legalBalls ?? 0) + (transition.recordedBall.isLegalDelivery ? 1 : 0),
        runsConceded: (prevB?.runsConceded ?? 0) + transition.recordedBall.bowlerRunsConceded,
        wickets: (prevB?.wickets ?? 0) + (transition.recordedBall.bowlerCreditedWicket ? 1 : 0),
        updatedAt: new Date(),
      });

      if (transition.isOverFirstBall && this.onFirstBallLock) {
        this.onFirstBallLock({
          matchId,
          matchCycle: ball.matchCycle,
          innings: ball.innings,
          overNumber: ball.over,
        });
      }

      const updatedMatch: MatchEntity = {
        id: matchId,
        ...transition.nextMatchState,
        updatedAt: new Date(),
      };
      this.matches.set(matchId, updatedMatch);

      let overRuns: number | undefined;
      if (transition.isOverComplete || transition.inningsEnded) {
        overRuns = await this.getOverRuns(
          matchId,
          ball.matchCycle,
          ball.innings,
          transition.completedOverNumber,
        );
      }

      if (options?.buildOutboxEvents) {
        const items = options.buildOutboxEvents({
          ball: { ...ball },
          match: { ...updatedMatch },
          transition,
          overRuns,
        });
        for (const item of items) {
          this.outbox.push({
            id: randomUUID(),
            eventName: item.eventName,
            payload: item.payload,
            attempts: 0,
            lastError: null,
            lockedBy: null,
            lockedUntil: null,
            processedAt: null,
            createdAt: new Date(),
          });
        }
      }

      return { ball: { ...ball }, match: { ...updatedMatch }, transition, overRuns };
    });
  }

  async listPendingOutboxEvents(limit = 50): Promise<OutboxEventRecord[]> {
    const nowMs = Date.now();
    return this.outbox
      .filter((e) => e.processedAt === null && (!e.lockedUntil || e.lockedUntil.getTime() < nowMs))
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  async claimPendingOutboxEvents(
    workerId: string,
    limit = 50,
    leaseMs = 30000,
  ): Promise<OutboxEventRecord[]> {
    const nowMs = Date.now();
    const leaseUntil = new Date(nowMs + leaseMs);
    const claimed: OutboxEventRecord[] = [];
    for (const row of this.outbox) {
      if (claimed.length >= limit) break;
      if (row.processedAt !== null) continue;
      if (row.lockedUntil && row.lockedUntil.getTime() >= nowMs) continue;
      row.lockedBy = workerId;
      row.lockedUntil = leaseUntil;
      claimed.push({ ...row });
    }
    return claimed;
  }

  async markOutboxProcessed(id: string): Promise<void> {
    const found = this.outbox.find((e) => e.id === id);
    if (found) {
      found.processedAt = new Date();
      found.lastError = null;
      found.lockedBy = null;
      found.lockedUntil = null;
    }
  }

  async markOutboxFailed(id: string, errorMessage: string): Promise<void> {
    const found = this.outbox.find((e) => e.id === id);
    if (found) {
      found.attempts += 1;
      found.lastError = errorMessage;
      found.lockedBy = null;
      found.lockedUntil = null;
    }
  }

  async getPlayerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<PlayerStatsEntity[]> {
    return Array.from(this.playerStats.values())
      .filter((p) => p.matchId === matchId && p.matchCycle === matchCycle && p.innings === innings)
      .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  }

  async getBowlerStats(
    matchId: string,
    matchCycle: number,
    innings: number,
  ): Promise<BowlerStatsEntity[]> {
    return Array.from(this.bowlerStats.values())
      .filter((b) => b.matchId === matchId && b.matchCycle === matchCycle && b.innings === innings)
      .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  }

  async saveInningsSummary(input: {
    matchId: string;
    matchCycle: number;
    innings: number;
    highlights: string[];
    summaryText: string;
    aiVersion?: string;
  }): Promise<InningsSummaryEntity> {
    const key = `${input.matchId}:${input.matchCycle}:${input.innings}`;
    const entity: InningsSummaryEntity = {
      id: this.summaries.get(key)?.id ?? randomUUID(),
      matchId: input.matchId,
      matchCycle: input.matchCycle,
      innings: input.innings,
      highlights: input.highlights,
      summaryText: input.summaryText,
      aiVersion: input.aiVersion ?? null,
      createdAt: new Date(),
    };
    this.summaries.set(key, entity);
    return entity;
  }

  async getInningsSummaries(matchId: string, matchCycle: number): Promise<InningsSummaryEntity[]> {
    return Array.from(this.summaries.values())
      .filter((s) => s.matchId === matchId && s.matchCycle === matchCycle)
      .sort((a, b) => a.innings - b.innings);
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallEntity[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.seq > sinceSeq)
      .slice(0, limit)
      .map((b) => ({ ...b }));
  }

  async getLatestBalls(matchId: string, limit = 30): Promise<BallEntity[]> {
    const matched = this.balls.filter((b) => b.matchId === matchId);
    return matched.slice(-limit).map((b) => ({ ...b }));
  }

  async getOverRuns(
    matchId: string,
    matchCycle: number,
    innings: number,
    overNumber: number,
  ): Promise<number> {
    return this.balls
      .filter(
        (b) =>
          b.matchId === matchId &&
          b.matchCycle === matchCycle &&
          b.innings === innings &&
          b.over === overNumber,
      )
      .reduce((sum, b) => sum + b.runs + b.extras, 0);
  }

  async getLatestSeq(matchId: string): Promise<number> {
    const matched = this.balls.filter((b) => b.matchId === matchId);
    return matched.length > 0 ? matched[matched.length - 1].seq : 0;
  }

  async updateCommentary(seq: number, commentary: string, aiVersion?: string): Promise<void> {
    const ball = this.balls.find((b) => b.seq === seq);
    if (ball) {
      ball.commentary = commentary;
      ball.aiVersion = aiVersion ?? null;
    }
  }
}
