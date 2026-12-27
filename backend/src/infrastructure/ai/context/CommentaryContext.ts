import { formatOversDisplay } from '../../../domain/entities/Match';

export interface BallCommentaryContext {
  runs: number;
  wicket: boolean;
  over: string;
}

/**
 * Builds minimal ball-only context for Stage 7 AI commentary (zero batsman/DB bloat).
 */
export function buildCommentaryContext(params: {
  runs: number;
  wicket: boolean;
  over: number;
  ball: number;
}): BallCommentaryContext {
  return {
    runs: params.runs,
    wicket: params.wicket,
    over: formatOversDisplay(params.over, params.ball),
  };
}
