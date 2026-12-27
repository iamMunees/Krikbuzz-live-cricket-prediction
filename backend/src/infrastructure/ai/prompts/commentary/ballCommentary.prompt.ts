import type { BallCommentaryContext } from '../../context/CommentaryContext';

/**
 * Versioned prompt for Stage 7 single-line (<20 words) ball commentary from minimal ball data.
 */
export function buildCommentaryPrompt(ctx: BallCommentaryContext): {
  systemPrompt: string;
  userPrompt: string;
} {
  return {
    systemPrompt:
      'You are a cricket commentator. Generate ONE sentence under 20 words. Only use Runs, Wicket, and Over. Do not invent batsman names.',
    userPrompt: JSON.stringify({
      runs: ctx.runs,
      wicket: ctx.wicket,
      over: ctx.over,
    }),
  };
}
