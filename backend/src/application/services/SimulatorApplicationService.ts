import {
  buildMatchPlayersSeed,
  getMatchCatalog,
  getMatchContextConfig,
} from '../../config/matches';
import type { BallOutcome, MatchEntity } from '../../domain/entities/Match';
import type { DomainEventMap, DomainEventName } from '../../domain/events/DomainEvents';
import { MatchEngine } from '../../domain/MatchEngine';
import type {
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../domain/repositories/IMatchRepository';
import { ScoreCalculator } from '../../domain/ScoreCalculator';
import type { EventBus } from '../../infrastructure/events/EventBus';
import type { OutboxRelay } from '../../infrastructure/events/OutboxRelay';
import { buildMatchDomainEvents } from './OutboxBuilder';

export interface SimulatorServiceOptions {
  maxOvers?: number;
  maxWickets?: number;
  matchEngine?: MatchEngine;
  scoreCalculator?: ScoreCalculator;
  outboxRelay?: OutboxRelay;
  autoRestartOnFinish?: boolean;
}

/**
 * Coordinates match initialization, simulator ticks, transactional persistence + outbox, and post-commit dispatch.
 */
export class SimulatorApplicationService {
  private readonly matchEngine: MatchEngine;
  private readonly scoreCalculator: ScoreCalculator;
  private paused = false;

  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly matchCommandRepo: IMatchCommandRepository,
    private readonly eventBus: EventBus,
    private readonly options: SimulatorServiceOptions = {},
  ) {
    this.matchEngine = options.matchEngine ?? new MatchEngine();
    this.scoreCalculator = options.scoreCalculator ?? new ScoreCalculator(this.matchEngine);
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  isPaused(): boolean {
    return this.paused;
  }

  private async alignCreaseWithTeamRosters(match: MatchEntity): Promise<MatchEntity> {
    if (match.status === 'UPCOMING') return match;

    const cfg = getMatchContextConfig(match.id);
    const activeBatters = match.innings === 2 ? cfg.innings2BattingLineup : cfg.battingLineup;
    const activeBowlers = match.innings === 2 ? cfg.innings2BowlingAttack : cfg.bowlingAttack;

    const updates: Partial<Pick<MatchEntity, 'currentBatsman' | 'nonStriker' | 'currentBowler'>> =
      {};

    if (activeBowlers.length > 0 && !activeBowlers.includes(match.currentBowler)) {
      updates.currentBowler = activeBowlers[match.overNumber % activeBowlers.length];
    }
    if (activeBatters.length >= 2 && !activeBatters.includes(match.currentBatsman)) {
      updates.currentBatsman = activeBatters[Math.min(match.wickets, activeBatters.length - 1)];
    }
    if (
      activeBatters.length >= 2 &&
      (!activeBatters.includes(match.nonStriker) ||
        (updates.currentBatsman ?? match.currentBatsman) === match.nonStriker)
    ) {
      const candidate =
        activeBatters.find((name) => name !== (updates.currentBatsman ?? match.currentBatsman)) ??
        activeBatters[1];
      updates.nonStriker = candidate;
    }

    if (Object.keys(updates).length > 0 && this.matchCommandRepo.alignMatchCreasePlayers) {
      return this.matchCommandRepo.alignMatchCreasePlayers(match.id, updates);
    }
    return { ...match, ...updates };
  }

  async ensureMatch(matchId = 'demo'): Promise<MatchEntity> {
    const cfg = getMatchContextConfig(matchId);
    const scheduledAt = cfg.scheduledAtIso ? new Date(cfg.scheduledAtIso) : null;
    const defaults = {
      status: cfg.scheduleState === 'UPCOMING' ? ('UPCOMING' as const) : ('LIVE' as const),
      dataSource: 'SIMULATOR',
      scheduledAt,
      maxOvers: cfg.maxOvers ?? this.options.maxOvers ?? 20,
      maxWickets: cfg.maxWickets ?? this.options.maxWickets ?? 10,
      currentBatsman: cfg.battingLineup[0],
      nonStriker: cfg.battingLineup[1],
      currentBowler: cfg.bowlingAttack[0],
    };
    const ensured = this.matchCommandRepo.ensureMatch
      ? await this.matchCommandRepo.ensureMatch(matchId, defaults)
      : await this.matchCommandRepo.ensureDemoMatch(defaults);

    if (this.matchCommandRepo.syncMatchPlayers) {
      await this.matchCommandRepo.syncMatchPlayers(matchId, buildMatchPlayersSeed(cfg));
    }

    return this.alignCreaseWithTeamRosters(ensured);
  }

  async ensureDemoMatch(): Promise<MatchEntity> {
    return this.ensureMatch('demo');
  }

  async ensureConfiguredMatches(): Promise<MatchEntity[]> {
    const catalog = getMatchCatalog();
    const ensured: MatchEntity[] = [];
    for (const entry of catalog) {
      ensured.push(await this.ensureMatch(entry.id));
    }
    return ensured;
  }

  /**
   * Simulates one legal delivery (unless paused or non-live), persists atomically with outbox, and dispatches events.
   */
  async simulateBall(params?: {
    matchId?: string;
    forcedOutcome?: BallOutcome;
    ignorePause?: boolean;
  }) {
    const matchId = params?.matchId ?? 'demo';
    if (this.paused && !params?.ignorePause) {
      return null;
    }

    const matchCfg = getMatchContextConfig(matchId);
    let match = await this.matchQueryRepo.findById(matchId);
    if (!match && (matchId === 'demo' || matchCfg.scheduleState === 'LIVE')) {
      match = await this.ensureMatch(matchId);
    }
    if (!match) {
      throw new Error(`Match ${matchId} not found`);
    }

    if (!params?.ignorePause && match.simulatorPaused) {
      return null;
    }

    if (match.status === 'UPCOMING' || match.status === 'FINISHED') {
      return null;
    }

    if (match.dataSource === 'OFFICIAL_FEED' && !params?.ignorePause) {
      return null;
    }

    const aligned = await this.alignCreaseWithTeamRosters(match);
    const outcome = params?.forcedOutcome ?? this.matchEngine.generateBallOutcome();
    const useOutbox = Boolean(this.options.outboxRelay);

    const persisted = await this.matchCommandRepo.persistBallAndAdvanceMatch(
      matchId,
      (lockedMatch) =>
        this.scoreCalculator.applyBall(
          {
            ...lockedMatch,
            currentBatsman: aligned.currentBatsman,
            nonStriker: aligned.nonStriker,
            currentBowler: aligned.currentBowler,
          },
          outcome,
          {
            innings1BattingLineup: matchCfg.battingLineup,
            innings1BowlingAttack: matchCfg.bowlingAttack,
            innings2BattingLineup: matchCfg.innings2BattingLineup,
            innings2BowlingAttack: matchCfg.innings2BowlingAttack,
          },
          { autoRestartOnFinish: this.options.autoRestartOnFinish },
        ),
      useOutbox ? { buildOutboxEvents: (res) => buildMatchDomainEvents(res) } : undefined,
    );

    if (this.options.outboxRelay) {
      await this.options.outboxRelay.drainOnce();
    } else {
      for (const ev of buildMatchDomainEvents(persisted)) {
        const eventName = ev.eventName as DomainEventName;
        await this.eventBus.publish(
          eventName,
          ev.payload as unknown as DomainEventMap[typeof eventName],
        );
      }
    }

    return persisted;
  }
}
