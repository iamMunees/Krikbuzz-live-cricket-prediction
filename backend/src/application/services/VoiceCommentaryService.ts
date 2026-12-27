import { CommentaryGenerator } from '../../domain/CommentaryGenerator';
import type { BallEntity, MatchEntity } from '../../domain/entities/Match';
import {
  COMMENTARY_LANGUAGES,
  COMMENTARY_PERSONALITIES,
  COMMENTARY_STYLES,
  VOICE_PROFILES,
  buildNativeTemplateTranslation,
  buildStyledEnglishBase,
  buildTranslationPrompt,
  classifyVoiceWorthyEvent,
  getLanguageMeta,
  getPersonalityMeta,
  getVoiceProfileMeta,
  normalizeLang,
  normalizePersonality,
  normalizeStyle,
  normalizeVoiceProfile,
  type CommentaryLang,
  type CommentaryPersonality,
  type CommentaryStyle,
  type ImportantVoiceEvent,
  type VoiceProfileId,
} from '../../domain/VoiceCommentaryPipeline';
import type { IAIProvider } from '../../infrastructure/ai/providers/IAIProvider';

export interface TranslatedCommentaryItem {
  seq: number;
  over: number;
  ball: number;
  runs: number;
  wicket: boolean;
  lang: CommentaryLang;
  bcp47: string;
  style: CommentaryStyle;
  personality: CommentaryPersonality;
  text: string;
  englishBase: string;
  shouldSpeak: boolean;
  eventTag: ImportantVoiceEvent | null;
  translatedBy: 'cache' | 'ai-translate' | 'native-template' | 'base-en';
}

export interface CachedAudioEntry {
  cacheKey: string;
  seq: number;
  lang: CommentaryLang;
  bcp47: string;
  style: CommentaryStyle;
  personality: CommentaryPersonality;
  voice: VoiceProfileId;
  text: string;
  shouldSpeak: boolean;
  eventTag: ImportantVoiceEvent | null;
  pitch: number;
  rateBias: number;
  audioMode: 'mpeg-cached' | 'browser-tts-cached';
  audioBase64?: string;
  createdAt: number;
}

/**
 * Shared single-base -> translate -> cache commentary & TTS pipeline.
 * Ensures 100 fans watching the same ball reuse ONE cached translation & audio entry.
 */
export class VoiceCommentaryService {
  private readonly generator = new CommentaryGenerator();
  private readonly translationCache = new Map<
    string,
    { text: string; translatedBy: TranslatedCommentaryItem['translatedBy']; createdAt: number }
  >();
  private readonly audioCache = new Map<string, CachedAudioEntry>();
  private cacheHits = 0;
  private cacheMisses = 0;
  private audioHits = 0;
  private audioMisses = 0;

  constructor(
    private readonly aiProvider?: IAIProvider | null,
    private readonly options: { maxCacheEntries?: number; timeoutMs?: number } = {},
  ) {}

  getConfig() {
    return {
      languages: COMMENTARY_LANGUAGES,
      styles: COMMENTARY_STYLES,
      personalities: COMMENTARY_PERSONALITIES,
      voices: VOICE_PROFILES,
      cacheStats: this.getCacheStats(),
    };
  }

  getCacheStats() {
    return {
      translationEntries: this.translationCache.size,
      audioEntries: this.audioCache.size,
      translationHits: this.cacheHits,
      translationMisses: this.cacheMisses,
      audioHits: this.audioHits,
      audioMisses: this.audioMisses,
    };
  }

  private evictIfNeeded<T>(map: Map<string, T>, maxSize = 600): void {
    if (map.size <= maxSize) return;
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) {
      map.delete(firstKey);
    }
  }

  async renderBallCommentary(params: {
    ball: BallEntity;
    match?: MatchEntity | null;
    previousBallsAsc?: BallEntity[];
    lang?: string | null;
    style?: string | null;
    personality?: string | null;
  }): Promise<TranslatedCommentaryItem> {
    const lang = normalizeLang(params.lang);
    const style = normalizeStyle(params.style);
    const personality = normalizePersonality(params.personality);
    const langMeta = getLanguageMeta(lang);

    const { shouldSpeak, eventTag } = classifyVoiceWorthyEvent({
      ball: params.ball,
      match: params.match,
      previousBallsAsc: params.previousBallsAsc,
    });

    // Generate or reuse the single English base text first (cost-efficient pipeline).
    const englishBase =
      style === 'classic' && params.ball.commentary?.trim()
        ? params.ball.commentary.trim()
        : buildStyledEnglishBase({ ball: params.ball, style, eventTag });

    if (lang === 'en') {
      return {
        seq: params.ball.seq,
        over: params.ball.over,
        ball: params.ball.ball,
        runs: params.ball.runs,
        wicket: params.ball.wicket,
        lang,
        bcp47: langMeta.bcp47,
        style,
        personality,
        text: englishBase,
        englishBase,
        shouldSpeak,
        eventTag,
        translatedBy: 'base-en',
      };
    }

    const cacheKey = `${params.ball.seq}:${lang}:${style}:${personality}`;
    const cached = this.translationCache.get(cacheKey);
    if (cached) {
      this.cacheHits += 1;
      return {
        seq: params.ball.seq,
        over: params.ball.over,
        ball: params.ball.ball,
        runs: params.ball.runs,
        wicket: params.ball.wicket,
        lang,
        bcp47: langMeta.bcp47,
        style,
        personality,
        text: cached.text,
        englishBase,
        shouldSpeak,
        eventTag,
        translatedBy: 'cache',
      };
    }

    this.cacheMisses += 1;
    let translatedText = '';
    let translatedBy: TranslatedCommentaryItem['translatedBy'] = 'native-template';

    // Translate single base English commentary via LLM when a real provider is active.
    if (this.aiProvider && this.aiProvider.name !== 'mock') {
      try {
        const prompt = buildTranslationPrompt({
          englishBase,
          targetLang: lang,
          style,
          personality,
        });
        const resp = await this.aiProvider.generateText({
          systemPrompt: prompt.systemPrompt,
          userPrompt: prompt.userPrompt,
          timeoutMs: this.options.timeoutMs ?? 3000,
          maxTokens: 90,
          temperature: 0.2,
        });
        if (resp.provider !== 'mock' && resp.text.trim()) {
          translatedText = this.generator.enforceSingleLine(resp.text, 22);
          translatedBy = 'ai-translate';
        }
      } catch {
        // Fall back smoothly to deterministic native-script templates.
      }
    }

    if (!translatedText) {
      translatedText = buildNativeTemplateTranslation({
        ball: params.ball,
        lang,
        style,
        eventTag,
      });
      translatedBy = 'native-template';
    }

    this.evictIfNeeded(this.translationCache, this.options.maxCacheEntries ?? 600);
    this.translationCache.set(cacheKey, {
      text: translatedText,
      translatedBy,
      createdAt: Date.now(),
    });

    return {
      seq: params.ball.seq,
      over: params.ball.over,
      ball: params.ball.ball,
      runs: params.ball.runs,
      wicket: params.ball.wicket,
      lang,
      bcp47: langMeta.bcp47,
      style,
      personality,
      text: translatedText,
      englishBase,
      shouldSpeak,
      eventTag,
      translatedBy,
    };
  }

  async renderBallList(params: {
    ballsDesc: BallEntity[];
    match?: MatchEntity | null;
    lang?: string | null;
    style?: string | null;
    personality?: string | null;
  }): Promise<TranslatedCommentaryItem[]> {
    const asc = [...params.ballsDesc].sort((a, b) => a.seq - b.seq);
    const results: TranslatedCommentaryItem[] = [];
    for (let i = 0; i < asc.length; i++) {
      const rendered = await this.renderBallCommentary({
        ball: asc[i],
        match: params.match,
        previousBallsAsc: asc.slice(0, i),
        lang: params.lang,
        style: params.style,
        personality: params.personality,
      });
      results.push(rendered);
    }
    return results.reverse();
  }

  async getOrCreateAudioEntry(params: {
    ball: BallEntity;
    match?: MatchEntity | null;
    previousBallsAsc?: BallEntity[];
    lang?: string | null;
    style?: string | null;
    personality?: string | null;
    voice?: string | null;
  }): Promise<{ entry: CachedAudioEntry; cacheHit: boolean }> {
    const lang = normalizeLang(params.lang);
    const style = normalizeStyle(params.style);
    const personality = normalizePersonality(params.personality);
    const voice = normalizeVoiceProfile(params.voice);

    const cacheKey = `${params.ball.seq}:${lang}:${style}:${personality}:${voice}`;
    const existing = this.audioCache.get(cacheKey);
    if (existing) {
      this.audioHits += 1;
      return { entry: existing, cacheHit: true };
    }

    this.audioMisses += 1;
    const translated = await this.renderBallCommentary({
      ball: params.ball,
      match: params.match,
      previousBallsAsc: params.previousBallsAsc,
      lang,
      style,
      personality,
    });

    const pMeta = getPersonalityMeta(personality);
    const vMeta = getVoiceProfileMeta(voice);

    const entry: CachedAudioEntry = {
      cacheKey,
      seq: params.ball.seq,
      lang,
      bcp47: translated.bcp47,
      style,
      personality,
      voice,
      text: translated.text,
      shouldSpeak: translated.shouldSpeak,
      eventTag: translated.eventTag,
      pitch: Math.max(0.7, Math.min(1.4, Number((vMeta.pitch + pMeta.pitchOffset).toFixed(2)))),
      rateBias: Number((vMeta.rateBias * pMeta.rateMultiplier).toFixed(2)),
      audioMode: 'browser-tts-cached',
      createdAt: Date.now(),
    };

    this.evictIfNeeded(this.audioCache, this.options.maxCacheEntries ?? 600);
    this.audioCache.set(cacheKey, entry);

    return { entry, cacheHit: false };
  }
}
