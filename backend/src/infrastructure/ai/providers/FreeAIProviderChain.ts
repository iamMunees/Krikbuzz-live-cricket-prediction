import { getLogger } from '../../observability/logger';
import { CircuitBreaker } from './CircuitBreaker';
import type { AiGenerateRequest, AiGenerateResponse, IAIProvider } from './IAIProvider';

export type ProviderName = 'groq' | 'gemini' | 'cerebras' | 'openrouter' | 'ollama' | 'mock';

export interface FreeAIProviderConfig {
  primaryProvider: ProviderName;
  modelOverride?: string;
  groqApiKey?: string;
  geminiApiKey?: string;
  cerebrasApiKey?: string;
  openRouterApiKey?: string;
  ollamaBaseUrl?: string;
  maxRetries?: number;
}

const DEFAULT_MODELS: Record<Exclude<ProviderName, 'mock'>, string> = {
  groq: 'openai/gpt-oss-20b',
  gemini: 'gemini-3.5-flash-lite',
  cerebras: 'llama3.1-8b',
  openrouter: 'openrouter/free',
  ollama: 'llama3.2',
};

function computeBackoffWithJitter(attempt: number): number {
  const base = Math.min(200 * 2 ** attempt, 1200);
  return base + Math.floor(Math.random() * 120);
}

/**
 * Multi-provider free AI gateway supporting Groq, Google Gemini, Cerebras, OpenRouter, and Ollama
 * with per-provider circuit breakers and exponential backoff with jitter.
 */
export class FreeAIProviderChain implements IAIProvider {
  private readonly breakers = new Map<ProviderName, CircuitBreaker>();

  constructor(private readonly config: FreeAIProviderConfig) {
    (['groq', 'gemini', 'cerebras', 'openrouter', 'ollama'] as const).forEach((name) => {
      this.breakers.set(name, new CircuitBreaker(3, 30000));
    });
  }

  get name(): string {
    return this.config.primaryProvider;
  }

  async generateText(req: AiGenerateRequest): Promise<AiGenerateResponse> {
    const logger = getLogger();
    const candidates = this.resolveProviderOrder();
    let lastError: Error | null = null;

    for (const provider of candidates) {
      if (provider === 'mock') {
        return {
          text: 'Solid cricket execution!',
          provider: 'mock',
          model: 'mock-v1',
          latencyMs: 1,
        };
      }

      const breaker = this.breakers.get(provider);
      if (breaker && !breaker.canExecute()) {
        continue;
      }

      const maxRetries = req.timeoutMs <= 1500 ? 0 : (this.config.maxRetries ?? 1);
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const startedAt = Date.now();
        try {
          const result = await this.invokeProvider(provider, req);
          breaker?.recordSuccess();
          logger.debug(
            { provider: result.provider, model: result.model, latency: result.latencyMs },
            'AI provider request succeeded',
          );
          return result;
        } catch (err) {
          lastError = err instanceof Error ? err : new Error('Unknown AI provider error');
          logger.warn(
            { provider, attempt, latency: Date.now() - startedAt, err: lastError.message },
            'AI provider attempt failed',
          );

          const isTimeout = lastError.name === 'TimeoutError' || lastError.name === 'AbortError';
          if (attempt < maxRetries && !isTimeout) {
            await new Promise((r) => setTimeout(r, computeBackoffWithJitter(attempt)));
            continue;
          }
          breaker?.recordFailure();
          break;
        }
      }
    }

    throw lastError ?? new Error('No AI provider available');
  }

  private resolveProviderOrder(): ProviderName[] {
    const ordered: ProviderName[] = [this.config.primaryProvider];
    const fallbacks: ProviderName[] = ['groq', 'gemini', 'cerebras', 'openrouter', 'ollama'];

    for (const candidate of fallbacks) {
      if (!ordered.includes(candidate) && this.isConfigured(candidate)) {
        ordered.push(candidate);
      }
    }

    return ordered.filter((p) => p === 'mock' || this.isConfigured(p));
  }

  private isConfigured(provider: ProviderName): boolean {
    if (provider === 'groq') return Boolean(this.config.groqApiKey);
    if (provider === 'gemini') return Boolean(this.config.geminiApiKey);
    if (provider === 'cerebras') return Boolean(this.config.cerebrasApiKey);
    if (provider === 'openrouter') return Boolean(this.config.openRouterApiKey);
    if (provider === 'ollama') return Boolean(this.config.ollamaBaseUrl);
    return true;
  }

  private async invokeProvider(
    provider: Exclude<ProviderName, 'mock'>,
    req: AiGenerateRequest,
  ): Promise<AiGenerateResponse> {
    const model =
      provider === this.config.primaryProvider && this.config.modelOverride
        ? this.config.modelOverride
        : DEFAULT_MODELS[provider];

    const startedAt = Date.now();
    if (provider === 'gemini') {
      const apiKey = this.config.geminiApiKey!;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(req.timeoutMs),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
          generationConfig: {
            maxOutputTokens: req.maxTokens ?? 120,
            temperature: req.temperature ?? 0.3,
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) throw new Error('Gemini returned empty text');
      return { text, provider: 'gemini', model, latencyMs: Date.now() - startedAt };
    }

    const endpointMap: Record<Exclude<ProviderName, 'mock' | 'gemini'>, string> = {
      groq: 'https://api.groq.com/openai/v1/chat/completions',
      cerebras: 'https://api.cerebras.ai/v1/chat/completions',
      openrouter: 'https://openrouter.ai/api/v1/chat/completions',
      ollama: `${(this.config.ollamaBaseUrl ?? 'http://localhost:11434').replace(/\/$/, '')}/v1/chat/completions`,
    };

    const apiKeyMap: Record<Exclude<ProviderName, 'mock' | 'gemini'>, string> = {
      groq: this.config.groqApiKey ?? '',
      cerebras: this.config.cerebrasApiKey ?? '',
      openrouter: this.config.openRouterApiKey ?? '',
      ollama: 'ollama',
    };

    const res = await fetch(endpointMap[provider], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKeyMap[provider]}`,
      },
      signal: AbortSignal.timeout(req.timeoutMs),
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
        max_tokens: req.maxTokens ?? 120,
        temperature: req.temperature ?? 0.3,
      }),
    });

    if (!res.ok) {
      throw new Error(`${provider} HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error(`${provider} returned empty content`);
    return { text, provider, model, latencyMs: Date.now() - startedAt };
  }
}
