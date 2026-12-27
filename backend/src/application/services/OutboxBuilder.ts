import { formatOversDisplay, type BallEntity, type MatchEntity } from '../../domain/entities/Match';
import type { OutboxEventInput } from '../../domain/repositories/IMatchRepository';
import type { BallApplicationResult } from '../../domain/ScoreCalculator';

/**
 * Builds canonical domain event records for either transactional Outbox persistence or direct EventBus publish.
 */
export function buildMatchDomainEvents(persisted: {
  ball: BallEntity;
  match: MatchEntity;
  transition: BallApplicationResult;
  overRuns?: number;
}): OutboxEventInput[] {
  const { ball, match, transition, overRuns } = persisted;
  const events: OutboxEventInput[] = [
    {
      eventName: 'BallCreated',
      payload: {
        matchId: ball.matchId,
        matchCycle: ball.matchCycle,
        seq: ball.seq,
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball,
        runs: ball.runs,
        extras: ball.extras,
        extraType: ball.extraType,
        isLegalDelivery: ball.isLegalDelivery,
        wicket: ball.wicket,
        dismissalType: ball.dismissalType,
        batsmanName: ball.batsmanName,
        bowlerName: ball.bowlerName,
        scoreRuns: ball.scoreRuns,
        scoreWickets: ball.scoreWickets,
        isOverFirstBall: transition.isOverFirstBall,
        isOverComplete: transition.isOverComplete,
        sourceEventId: ball.sourceEventId ?? null,
        dataSource: match.dataSource ?? 'SIMULATOR',
        timestamp: ball.timestamp.toISOString(),
      },
    },
  ];

  if ((transition.isOverComplete || transition.inningsEnded) && overRuns !== undefined) {
    events.push({
      eventName: 'OverFinished',
      payload: {
        matchId: ball.matchId,
        matchCycle: ball.matchCycle,
        innings: ball.innings,
        overNumber: transition.completedOverNumber,
        overRuns,
        totalRuns: ball.scoreRuns,
        totalWickets: ball.scoreWickets,
      },
    });
  }

  if (transition.inningsEnded && transition.endedInningsSnapshot) {
    events.push({
      eventName: 'InningsFinished',
      payload: {
        matchId: ball.matchId,
        matchCycle: transition.endedInningsSnapshot.matchCycle,
        innings: transition.endedInningsSnapshot.innings,
        runs: transition.endedInningsSnapshot.runs,
        wickets: transition.endedInningsSnapshot.wickets,
        overs: formatOversDisplay(
          transition.endedInningsSnapshot.overNumber,
          transition.endedInningsSnapshot.ballNumber,
        ),
      },
    });
  }

  if (transition.matchRestarted && transition.previousCycle !== undefined) {
    events.push({
      eventName: 'MatchRestarted',
      payload: {
        matchId: ball.matchId,
        previousCycle: transition.previousCycle,
        newCycle: match.matchCycle,
      },
    });
  }

  return events;
}
