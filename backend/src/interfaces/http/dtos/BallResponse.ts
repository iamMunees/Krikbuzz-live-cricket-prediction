import type { BallEntity } from '../../../domain/entities/Match';

export interface BallResponseDto {
  id: string;
  matchId: string;
  matchCycle: number;
  seq: number;
  sourceEventId?: string | null;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  wicket: boolean;
  dismissalType?: string | null;
  batsmanName: string | null;
  bowlerName: string | null;
  scoreRuns: number;
  scoreWickets: number;
  commentary: string | null;
  timestamp: string;
}

/**
 * Maps internal BallEntity to BallResponseDto.
 */
export function toBallResponseDto(ball: BallEntity): BallResponseDto {
  return {
    id: ball.id,
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    seq: ball.seq,
    ...(ball.sourceEventId ? { sourceEventId: ball.sourceEventId } : {}),
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    runs: ball.runs,
    extras: ball.extras,
    ...(ball.extraType ? { extraType: ball.extraType } : {}),
    ...(typeof ball.isLegalDelivery === 'boolean' ? { isLegalDelivery: ball.isLegalDelivery } : {}),
    wicket: ball.wicket,
    ...(ball.dismissalType !== undefined ? { dismissalType: ball.dismissalType } : {}),
    batsmanName: ball.batsmanName,
    bowlerName: ball.bowlerName,
    scoreRuns: ball.scoreRuns,
    scoreWickets: ball.scoreWickets,
    commentary: ball.commentary,
    timestamp: ball.timestamp.toISOString(),
  };
}
