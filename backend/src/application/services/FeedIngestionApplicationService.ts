import { buildMatchPlayersSeed, getMatchContextConfig } from '../../config/matches';
import type { DismissalType, ExtraType } from '../../domain/entities/Match';
import type { DomainEventMap, DomainEventName } from '../../domain/events/DomainEvents';
import type {
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../domain/repositories/IMatchRepository';
import { ScoreCalculator } from '../../domain/ScoreCalculator';
import type { EventBus } from '../../infrastructure/events/EventBus';
import type { OutboxRelay } from '../../infrastructure/events/OutboxRelay';
import { NotFoundError, ValidationError } from '../../shared/errors/AppError';
import { buildMatchDomainEvents } from './OutboxBuilder';

export interface IngestBallInput {
  matchId: string;
  sourceEventId: string;
  sourceTimestamp: string;
  runsOffBat: 0 | 1 | 2 | 3 | 4 | 6;
  extraType?: ExtraType;
  extras?: number;
  wicket?: boolean;
  dismissalType?: DismissalType;
  outBatter?: 'STRIKER' | 'NON_STRIKER';
  batsmanName?: string;
  bowlerName?: string;
  rejectOutOfOrder?: boolean;
}

/**
 * Idempotent ingestion service for official/scored cricket delivery feeds (supporting wides, no-balls, byes, run-outs, and FINISHED state).
 */
export class FeedIngestionApplicationService {
  private readonly calculator = new ScoreCalculator();

  constructor(
    private readonly matchQueryRepo: IMatchQueryRepository,
    private readonly matchCommandRepo: IMatchCommandRepository,
    private readonly eventBus: EventBus,
    private readonly options: { outboxRelay?: OutboxRelay } = {},
  ) {}

  async ingestBall(input: IngestBallInput) {
    const parsedTime = new Date(input.sourceTimestamp);
    if (Number.isNaN(parsedTime.getTime())) {
      throw new ValidationError('sourceTimestamp must be a valid ISO timestamp');
    }

    const cfg = getMatchContextConfig(input.matchId);
    let match = await this.matchQueryRepo.findById(input.matchId);
    if (!match && input.matchId === 'demo') {
      match = this.matchCommandRepo.ensureMatch
        ? await this.matchCommandRepo.ensureMatch(input.matchId, {
            dataSource: 'OFFICIAL_FEED',
            currentBatsman: cfg.battingLineup[0],
            nonStriker: cfg.battingLineup[1],
            currentBowler: cfg.bowlingAttack[0],
          })
        : await this.matchCommandRepo.ensureDemoMatch({ dataSource: 'OFFICIAL_FEED' });
      if (this.matchCommandRepo.syncMatchPlayers) {
        await this.matchCommandRepo.syncMatchPlayers(input.matchId, buildMatchPlayersSeed(cfg));
      }
    }

    if (!match) {
      throw new NotFoundError(`Match ${input.matchId} not found`);
    }

    if (match.status === 'FINISHED') {
      throw new ValidationError(`Match ${input.matchId} is already FINISHED`);
    }

    if (match.status === 'UPCOMING') {
      await this.matchCommandRepo.updateMatchStatus(match.id, {
        status: 'LIVE',
        dataSource: 'OFFICIAL_FEED',
      });
    } else if (match.dataSource !== 'OFFICIAL_FEED') {
      await this.matchCommandRepo.updateMatchStatus(match.id, {
        dataSource: 'OFFICIAL_FEED',
      });
    }

    const useOutbox = Boolean(this.options.outboxRelay);
    const persisted = await this.matchCommandRepo.persistBallAndAdvanceMatch(
      input.matchId,
      (lockedMatch) =>
        this.calculator.applyDelivery(
          { ...lockedMatch, dataSource: 'OFFICIAL_FEED' },
          {
            runsOffBat: input.runsOffBat,
            extraType: input.extraType,
            extras: input.extras,
            wicket: input.wicket,
            dismissalType: input.dismissalType,
            outBatter: input.outBatter,
            batsmanName: input.batsmanName,
            bowlerName: input.bowlerName,
          },
          {
            innings1BattingLineup: cfg.battingLineup,
            innings1BowlingAttack: cfg.bowlingAttack,
            innings2BattingLineup: cfg.innings2BattingLineup,
            innings2BowlingAttack: cfg.innings2BowlingAttack,
          },
          {
            autoRestartOnFinish: false,
            sourceEventId: input.sourceEventId,
            sourceTimestamp: parsedTime,
          },
        ),
      {
        sourceEventId: input.sourceEventId,
        sourceTimestamp: parsedTime,
        rejectOutOfOrder: input.rejectOutOfOrder ?? true,
        ...(useOutbox ? { buildOutboxEvents: (res) => buildMatchDomainEvents(res) } : {}),
      },
    );

    if (persisted.idempotentReplay) {
      return persisted;
    }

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
