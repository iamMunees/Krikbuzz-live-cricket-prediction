import type { BallOutcome, DismissalType, ExtraType, MatchEntity } from './entities/Match';
import { BATTING_LINEUP, BOWLING_ATTACK, MatchEngine } from './MatchEngine';

export interface DeliveryInput {
  runsOffBat: 0 | 1 | 2 | 3 | 4 | 6;
  extraType?: ExtraType;
  extras?: number;
  wicket?: boolean;
  dismissalType?: DismissalType;
  outBatter?: 'STRIKER' | 'NON_STRIKER';
  batsmanName?: string;
  bowlerName?: string;
}

export interface MatchRosterOptions {
  innings1BattingLineup?: readonly string[];
  innings1BowlingAttack?: readonly string[];
  innings2BattingLineup?: readonly string[];
  innings2BowlingAttack?: readonly string[];
  battingLineup?: readonly string[];
  bowlingAttack?: readonly string[];
}

export interface BallApplicationOptions {
  autoRestartOnFinish?: boolean;
  sourceEventId?: string;
  sourceTimestamp?: Date;
}

export interface BallApplicationResult {
  recordedBall: {
    matchCycle: number;
    innings: number;
    over: number;
    ball: number;
    runs: number;
    runsOffBat: number;
    extras: number;
    extraType: ExtraType;
    isLegalDelivery: boolean;
    wicket: boolean;
    dismissalType: DismissalType | null;
    outBatterName: string | null;
    batsmanFacedBall: boolean;
    bowlerCreditedWicket: boolean;
    bowlerRunsConceded: number;
    batsmanName: string;
    bowlerName: string;
    scoreRuns: number;
    scoreWickets: number;
    sourceEventId?: string | null;
    sourceTimestamp?: Date | null;
  };
  nextMatchState: Omit<MatchEntity, 'id' | 'updatedAt'>;
  isOverFirstBall: boolean;
  isOverComplete: boolean;
  completedOverNumber: number;
  inningsEnded: boolean;
  endedInningsSnapshot?: {
    matchCycle: number;
    innings: number;
    runs: number;
    wickets: number;
    overNumber: number;
    ballNumber: number;
  };
  matchRestarted: boolean;
  matchFinished: boolean;
  previousCycle?: number;
}

/**
 * Pure cricket score & state transition calculator supporting extras, dismissals, legal balls, and real match completion.
 */
export class ScoreCalculator {
  constructor(private readonly engine: MatchEngine = new MatchEngine()) {}

  private resolveInningsRosters(innings: number, roster?: MatchRosterOptions) {
    const innings1Bat =
      roster?.innings1BattingLineup && roster.innings1BattingLineup.length >= 2
        ? roster.innings1BattingLineup
        : roster?.battingLineup && roster.battingLineup.length >= 2
          ? roster.battingLineup
          : BATTING_LINEUP;
    const innings1Bowl =
      roster?.innings1BowlingAttack && roster.innings1BowlingAttack.length >= 1
        ? roster.innings1BowlingAttack
        : roster?.bowlingAttack && roster.bowlingAttack.length >= 1
          ? roster.bowlingAttack
          : BOWLING_ATTACK;
    const innings2Bat =
      roster?.innings2BattingLineup && roster.innings2BattingLineup.length >= 2
        ? roster.innings2BattingLineup
        : innings1Bat;
    const innings2Bowl =
      roster?.innings2BowlingAttack && roster.innings2BowlingAttack.length >= 1
        ? roster.innings2BowlingAttack
        : innings1Bowl;

    return {
      activeLineup: innings === 2 ? innings2Bat : innings1Bat,
      activeAttack: innings === 2 ? innings2Bowl : innings1Bowl,
      innings1Bat,
      innings1Bowl,
      innings2Bat,
      innings2Bowl,
    };
  }

  applyBall(
    match: MatchEntity,
    outcome: BallOutcome,
    roster?: MatchRosterOptions,
    options?: BallApplicationOptions,
  ): BallApplicationResult {
    const isWicket = outcome === 'W';
    return this.applyDelivery(
      match,
      {
        runsOffBat: isWicket ? 0 : outcome,
        extraType: 'NONE',
        extras: 0,
        wicket: isWicket,
        dismissalType: isWicket ? 'BOWLED' : undefined,
      },
      roster,
      options,
    );
  }

  applyDelivery(
    match: MatchEntity,
    delivery: DeliveryInput,
    roster?: MatchRosterOptions,
    options?: BallApplicationOptions,
  ): BallApplicationResult {
    if (match.status === 'FINISHED') {
      throw new Error('Cannot record delivery on a FINISHED match');
    }

    const {
      activeLineup: lineup,
      activeAttack: attack,
      innings1Bat,
      innings1Bowl,
      innings2Bat,
      innings2Bowl,
    } = this.resolveInningsRosters(match.innings, roster);

    const extraType: ExtraType = delivery.extraType ?? 'NONE';
    const isLegalDelivery = extraType !== 'WIDE' && extraType !== 'NO_BALL';
    const extras =
      delivery.extras !== undefined
        ? Math.max(0, delivery.extras)
        : extraType === 'WIDE' || extraType === 'NO_BALL'
          ? 1
          : 0;
    const runsOffBat =
      extraType === 'WIDE' || extraType === 'BYE' || extraType === 'LEG_BYE'
        ? 0
        : delivery.runsOffBat;
    const totalDeliveryRuns = runsOffBat + extras;
    const isWicket = Boolean(delivery.wicket);
    const dismissalType: DismissalType | null = isWicket
      ? (delivery.dismissalType ?? 'BOWLED')
      : null;

    const ballOver = match.overNumber;
    const ballNumberInOver = isLegalDelivery ? match.ballNumber + 1 : match.ballNumber;
    const isOverFirstBall = isLegalDelivery && match.ballNumber === 0;
    const isOverComplete = isLegalDelivery && ballNumberInOver >= 6;

    const updatedRuns = match.runs + totalDeliveryRuns;
    const updatedWickets = match.wickets + (isWicket ? 1 : 0);

    const nextOverNumber = isOverComplete ? match.overNumber + 1 : match.overNumber;
    const nextBallNumber = isOverComplete ? 0 : ballNumberInOver;

    const batsmanName = delivery.batsmanName ?? match.currentBatsman;
    const bowlerName = delivery.bowlerName ?? match.currentBowler;
    const outBatter = delivery.outBatter ?? 'STRIKER';
    const outBatterName = isWicket
      ? outBatter === 'NON_STRIKER'
        ? match.nonStriker
        : batsmanName
      : null;

    let nextBatsman = batsmanName;
    let nextNonStriker = match.nonStriker;
    let nextBowler = bowlerName;
    let nextPartnershipRuns = match.partnershipRuns + totalDeliveryRuns;
    let nextPartnershipBalls = match.partnershipBalls + (isLegalDelivery ? 1 : 0);

    // Strike changes on odd runs completed before replacing any dismissed batter.
    const runningRuns = extraType === 'WIDE' ? Math.max(0, extras - 1) : totalDeliveryRuns;
    if (runningRuns % 2 === 1) {
      [nextBatsman, nextNonStriker] = [nextNonStriker, nextBatsman];
    }

    if (isWicket) {
      const incoming = this.engine.pickNextBatsman(updatedWickets, lineup);
      if (outBatter === 'NON_STRIKER') {
        nextNonStriker = incoming;
      } else {
        nextBatsman = incoming;
      }
      nextPartnershipRuns = 0;
      nextPartnershipBalls = 0;
    }

    if (isOverComplete) {
      [nextBatsman, nextNonStriker] = [nextNonStriker, nextBatsman];
      nextBowler = this.engine.pickNextBowler(nextOverNumber, attack);
    }

    const chaseTargetReached = match.innings === 2 && updatedRuns > match.innings1Runs;
    const inningsEnded =
      updatedWickets >= match.maxWickets || nextOverNumber >= match.maxOvers || chaseTargetReached;

    const batsmanFacedBall = extraType !== 'WIDE';
    const bowlerCreditedWicket = isWicket && dismissalType !== 'RUN_OUT';
    const bowlerRunsConceded =
      extraType === 'BYE' || extraType === 'LEG_BYE' ? runsOffBat : totalDeliveryRuns;

    const recordedBall = {
      matchCycle: match.matchCycle,
      innings: match.innings,
      over: ballOver,
      ball: isLegalDelivery ? ballNumberInOver : Math.max(1, match.ballNumber),
      runs: runsOffBat,
      runsOffBat,
      extras,
      extraType,
      isLegalDelivery,
      wicket: isWicket,
      dismissalType,
      outBatterName,
      batsmanFacedBall,
      bowlerCreditedWicket,
      bowlerRunsConceded,
      batsmanName,
      bowlerName,
      scoreRuns: updatedRuns,
      scoreWickets: updatedWickets,
      sourceEventId: options?.sourceEventId ?? null,
      sourceTimestamp: options?.sourceTimestamp ?? null,
    };

    if (!inningsEnded) {
      return {
        recordedBall,
        nextMatchState: {
          status: 'LIVE',
          dataSource: match.dataSource ?? 'SIMULATOR',
          scheduledAt: match.scheduledAt ?? null,
          simulatorPaused: match.simulatorPaused ?? false,
          matchCycle: match.matchCycle,
          innings: match.innings,
          innings1Runs: match.innings1Runs,
          innings1Wickets: match.innings1Wickets,
          runs: updatedRuns,
          wickets: updatedWickets,
          overNumber: nextOverNumber,
          ballNumber: nextBallNumber,
          currentBatsman: nextBatsman,
          nonStriker: nextNonStriker,
          currentBowler: nextBowler,
          partnershipRuns: nextPartnershipRuns,
          partnershipBalls: nextPartnershipBalls,
          maxOvers: match.maxOvers,
          maxWickets: match.maxWickets,
        },
        isOverFirstBall,
        isOverComplete,
        completedOverNumber: ballOver,
        inningsEnded: false,
        matchRestarted: false,
        matchFinished: false,
      };
    }

    const endedInningsSnapshot = {
      matchCycle: match.matchCycle,
      innings: match.innings,
      runs: updatedRuns,
      wickets: updatedWickets,
      overNumber: nextOverNumber,
      ballNumber: nextBallNumber,
    };

    if (match.innings === 1) {
      return {
        recordedBall,
        nextMatchState: {
          status: 'LIVE',
          dataSource: match.dataSource ?? 'SIMULATOR',
          scheduledAt: match.scheduledAt ?? null,
          simulatorPaused: match.simulatorPaused ?? false,
          matchCycle: match.matchCycle,
          innings: 2,
          innings1Runs: updatedRuns,
          innings1Wickets: updatedWickets,
          runs: 0,
          wickets: 0,
          overNumber: 0,
          ballNumber: 0,
          currentBatsman: innings2Bat[0],
          nonStriker: innings2Bat[1],
          currentBowler: innings2Bowl[0],
          partnershipRuns: 0,
          partnershipBalls: 0,
          maxOvers: match.maxOvers,
          maxWickets: match.maxWickets,
        },
        isOverFirstBall,
        isOverComplete,
        completedOverNumber: ballOver,
        inningsEnded: true,
        endedInningsSnapshot,
        matchRestarted: false,
        matchFinished: false,
      };
    }

    const autoRestart = options?.autoRestartOnFinish ?? match.dataSource !== 'OFFICIAL_FEED';

    if (!autoRestart) {
      return {
        recordedBall,
        nextMatchState: {
          status: 'FINISHED',
          dataSource: match.dataSource ?? 'OFFICIAL_FEED',
          scheduledAt: match.scheduledAt ?? null,
          simulatorPaused: match.simulatorPaused ?? false,
          matchCycle: match.matchCycle,
          innings: 2,
          innings1Runs: match.innings1Runs,
          innings1Wickets: match.innings1Wickets,
          runs: updatedRuns,
          wickets: updatedWickets,
          overNumber: nextOverNumber,
          ballNumber: nextBallNumber,
          currentBatsman: nextBatsman,
          nonStriker: nextNonStriker,
          currentBowler: nextBowler,
          partnershipRuns: nextPartnershipRuns,
          partnershipBalls: nextPartnershipBalls,
          maxOvers: match.maxOvers,
          maxWickets: match.maxWickets,
        },
        isOverFirstBall,
        isOverComplete,
        completedOverNumber: ballOver,
        inningsEnded: true,
        endedInningsSnapshot,
        matchRestarted: false,
        matchFinished: true,
      };
    }

    // Continuous simulator loop reset
    return {
      recordedBall,
      nextMatchState: {
        status: 'LIVE',
        dataSource: match.dataSource ?? 'SIMULATOR',
        scheduledAt: match.scheduledAt ?? null,
        simulatorPaused: match.simulatorPaused ?? false,
        matchCycle: match.matchCycle + 1,
        innings: 1,
        innings1Runs: 0,
        innings1Wickets: 0,
        runs: 0,
        wickets: 0,
        overNumber: 0,
        ballNumber: 0,
        currentBatsman: innings1Bat[0],
        nonStriker: innings1Bat[1],
        currentBowler: innings1Bowl[0],
        partnershipRuns: 0,
        partnershipBalls: 0,
        maxOvers: match.maxOvers,
        maxWickets: match.maxWickets,
      },
      isOverFirstBall,
      isOverComplete,
      completedOverNumber: ballOver,
      inningsEnded: true,
      endedInningsSnapshot,
      matchRestarted: true,
      matchFinished: false,
      previousCycle: match.matchCycle,
    };
  }
}
