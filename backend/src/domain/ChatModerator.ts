import type { IAIProvider } from '../infrastructure/ai/providers/IAIProvider';
import { buildModerationContext } from '../infrastructure/ai/context/ModerationContext';
import { buildModerationPrompt } from '../infrastructure/ai/prompts/moderation/chatModeration.prompt';

const DEFAULT_BLOCKLIST = [
  'stupid',
  'idiot',
  'moron',
  'dumb',
  'trash',
  'loser',
  'hate you',
  'kill yourself',
  'shut up',
  'bastard',
  'bitch',
  'fuck',
  'shit',
  'asshole',
] as const;

export type ModerationFailMode = 'open' | 'closed';

export interface ModerationDecision {
  allowed: boolean;
  source: 'local_blocklist' | 'ai' | 'fallback' | 'fallback_closed';
}

/**
 * Moderates fan chat messages with fast local blocklist and configurable AI timeout/outage behavior.
 */
export class ChatModerator {
  constructor(
    private readonly aiProvider?: IAIProvider | null,
    private readonly aiTimeoutMs = 1000,
    private readonly blocklist: readonly string[] = DEFAULT_BLOCKLIST,
    private readonly failMode: ModerationFailMode = 'open',
  ) {}

  containsBlockedLanguage(text: string): boolean {
    const normalized = text.toLowerCase();
    return this.blocklist.some((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(normalized);
    });
  }

  async moderate(rawMessage: string, useAi = true): Promise<ModerationDecision> {
    const ctx = buildModerationContext(rawMessage);

    // 1. Local bad-word fast check saves AI quota and immediately blocks obvious abuse.
    if (this.containsBlockedLanguage(ctx.message)) {
      return { allowed: false, source: 'local_blocklist' };
    }

    if (!useAi || !this.aiProvider) {
      return { allowed: true, source: 'fallback' };
    }

    // 2. AI Moderation with strict 1s timeout fallback so chat never stalls.
    try {
      const prompt = buildModerationPrompt(ctx.message);
      const response = await this.aiProvider.generateText({
        systemPrompt: prompt.systemPrompt,
        userPrompt: prompt.userPrompt,
        timeoutMs: this.aiTimeoutMs,
        maxTokens: 10,
        temperature: 0,
      });

      const verdict = response.text.trim().toUpperCase();
      if (verdict.includes('BLOCK')) {
        return { allowed: false, source: 'ai' };
      }
      return { allowed: true, source: 'ai' };
    } catch {
      if (this.failMode === 'closed') {
        return { allowed: false, source: 'fallback_closed' };
      }
      // Configurable fail-open mode: allow non-blocklisted messages when AI moderation times out.
      return { allowed: true, source: 'fallback' };
    }
  }
}
