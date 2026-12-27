import type { BallCommentaryContext } from '../../context/CommentaryContext';

/**
 * Deterministic cricket commentary templates used when free AI quotas are exhausted or unavailable.
 */
export function buildFallbackBallCommentary(ctx: BallCommentaryContext): string {
  if (ctx.wicket) {
    return `Big breakthrough at ${ctx.over} — the batter has to walk back!`;
  }
  if (ctx.runs === 6) {
    return `Massive six launched over the ropes at ${ctx.over}!`;
  }
  if (ctx.runs === 4) {
    return `Crisp boundary raced away to the fence at ${ctx.over}!`;
  }
  if (ctx.runs === 0) {
    return `Tight delivery at ${ctx.over}, no run scored.`;
  }
  return `Quick running at ${ctx.over} adds ${ctx.runs} run${ctx.runs > 1 ? 's' : ''} to the total.`;
}
