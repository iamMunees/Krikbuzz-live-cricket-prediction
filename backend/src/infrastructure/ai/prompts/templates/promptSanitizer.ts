/**
 * Trims and normalizes untrusted text snippets before embedding inside prompts.
 */
export function sanitizePromptInput(raw: string, maxLength = 500): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}
