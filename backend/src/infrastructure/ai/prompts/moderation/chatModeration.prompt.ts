/**
 * Versioned prompt for Stage 6 AI chat moderation returning strictly ALLOW or BLOCK.
 */
export function buildModerationPrompt(message: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  return {
    systemPrompt:
      'You are a chat safety classifier for a sports fan chat. Reply with exactly ALLOW or BLOCK and nothing else.',
    userPrompt: `Message:\n"${message.replace(/"/g, '\\"')}"\n\nTask:\nReturn\nALLOW\nor\nBLOCK\nDo not explain.`,
  };
}
