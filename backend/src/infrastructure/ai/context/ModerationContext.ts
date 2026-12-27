import { sanitizePromptInput } from '../prompts/templates/promptSanitizer';

export interface ModerationContext {
  message: string;
}

/**
 * Builds minimal sanitized message context for chat moderation.
 */
export function buildModerationContext(message: string): ModerationContext {
  return {
    message: sanitizePromptInput(message, 250),
  };
}
