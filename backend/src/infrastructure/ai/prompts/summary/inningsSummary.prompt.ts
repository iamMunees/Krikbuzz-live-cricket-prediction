/**
 * Versioned prompt for G2 AI Innings Summary producing up to 3 grounded highlights.
 */
export function buildInningsSummaryPrompt(scorecardText: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  return {
    systemPrompt:
      'Summarize innings. Maximum 3 highlights. Use only supplied scorecard. Never invent stats. Return 3 concise bullet points starting with "- ".',
    userPrompt: `Scorecard:\n${scorecardText}`,
  };
}
