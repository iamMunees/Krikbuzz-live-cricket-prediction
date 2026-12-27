import type {
  BallItem,
  CommentaryLang,
  CommentaryPersonality,
  CommentaryStyle,
  VoiceProfileId,
} from '@/types/cricket';

export const LANGUAGE_OPTIONS: ReadonlyArray<{
  code: CommentaryLang;
  label: string;
  nativeLabel: string;
  bcp47: string;
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English', bcp47: 'en-IN' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', bcp47: 'ta-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', bcp47: 'hi-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', bcp47: 'te-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', bcp47: 'kn-IN' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', bcp47: 'ml-IN' },
];

export const STYLE_OPTIONS: ReadonlyArray<{ id: CommentaryStyle; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'energetic', label: 'Energetic' },
  { id: 'funny', label: 'Funny' },
  { id: 'professional', label: 'Professional' },
  { id: 'kids', label: 'Kids' },
];

export const PERSONALITY_OPTIONS: ReadonlyArray<{
  id: CommentaryPersonality;
  label: string;
  defaultStyle: CommentaryStyle;
}> = [
  { id: 'classic-analyst', label: 'Classic Analyst', defaultStyle: 'classic' },
  { id: 'excited-presenter', label: 'Excited Sports Presenter', defaultStyle: 'energetic' },
  { id: 'calm-radio', label: 'Calm Radio Broadcaster', defaultStyle: 'professional' },
  { id: 'energetic-pbp', label: 'Energetic Play-by-Play', defaultStyle: 'energetic' },
];

export const VOICE_PROFILE_OPTIONS: ReadonlyArray<{
  id: VoiceProfileId;
  label: string;
  genderHint: 'male' | 'female';
  pitch: number;
  rateBias: number;
}> = [
  { id: 'male', label: 'Male', genderHint: 'male', pitch: 0.92, rateBias: 1.0 },
  { id: 'female', label: 'Female', genderHint: 'female', pitch: 1.12, rateBias: 1.0 },
  { id: 'commentator-1', label: 'AI Commentator 1', genderHint: 'male', pitch: 0.98, rateBias: 1.04 },
  { id: 'commentator-2', label: 'AI Commentator 2', genderHint: 'female', pitch: 1.06, rateBias: 0.96 },
];

export const VOICE_SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;

export interface VoiceCommentaryPrefs {
  lang: CommentaryLang;
  autoDetected: boolean;
  style: CommentaryStyle;
  personality: CommentaryPersonality;
  voice: VoiceProfileId;
  speed: 0.75 | 1 | 1.25 | 1.5;
  keyEventsOnly: boolean;
  muted: boolean;
}

const PREFS_KEY = 'livecricket_voice_commentary_prefs_v1';

/**
 * Smart browser locale detection (e.g. ta-IN -> ta, hi-IN -> hi, te-IN -> te, kn-IN -> kn, ml-IN -> ml).
 */
export function detectBrowserLanguage(localeInput?: string | null): CommentaryLang {
  const raw =
    localeInput ?? (typeof navigator !== 'undefined' ? navigator.language || navigator.languages?.[0] : 'en');
  const base = (raw || 'en').toLowerCase().split('-')[0].trim();
  const match = LANGUAGE_OPTIONS.find((opt) => opt.code === base);
  return match ? match.code : 'en';
}

export function getLanguageBcp47(lang: CommentaryLang): string {
  return LANGUAGE_OPTIONS.find((opt) => opt.code === lang)?.bcp47 ?? 'en-IN';
}

export function isImportantClientEvent(ball: BallItem): boolean {
  return Boolean(ball.wicket || ball.runs === 4 || ball.runs === 6);
}

export function loadVoicePrefs(): VoiceCommentaryPrefs {
  const detected = detectBrowserLanguage();
  const defaults: VoiceCommentaryPrefs = {
    lang: detected,
    autoDetected: detected !== 'en',
    style: 'classic',
    personality: 'classic-analyst',
    voice: 'male',
    speed: 1,
    keyEventsOnly: true,
    muted: true,
  };

  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<VoiceCommentaryPrefs>;
    return {
      lang: LANGUAGE_OPTIONS.some((l) => l.code === parsed.lang) ? parsed.lang! : defaults.lang,
      autoDetected: typeof parsed.autoDetected === 'boolean' ? parsed.autoDetected : false,
      style: STYLE_OPTIONS.some((s) => s.id === parsed.style) ? parsed.style! : defaults.style,
      personality: PERSONALITY_OPTIONS.some((p) => p.id === parsed.personality)
        ? parsed.personality!
        : defaults.personality,
      voice: VOICE_PROFILE_OPTIONS.some((v) => v.id === parsed.voice) ? parsed.voice! : defaults.voice,
      speed: VOICE_SPEED_OPTIONS.includes(parsed.speed as 0.75 | 1 | 1.25 | 1.5)
        ? (parsed.speed as 0.75 | 1 | 1.25 | 1.5)
        : 1,
      keyEventsOnly: typeof parsed.keyEventsOnly === 'boolean' ? parsed.keyEventsOnly : true,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : true,
    };
  } catch {
    return defaults;
  }
}

export function saveVoicePrefs(prefs: VoiceCommentaryPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota restrictions.
  }
}

/**
 * Selects the best available SpeechSynthesisVoice matching BCP-47 language and generic voice hint.
 */
export function pickBestBrowserVoice(
  voices: SpeechSynthesisVoice[],
  bcp47: string,
  voiceId: VoiceProfileId,
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;
  const langPrefix = bcp47.toLowerCase().split('-')[0];
  const exactLang = voices.filter((v) => v.lang.toLowerCase() === bcp47.toLowerCase());
  const sameLang =
    exactLang.length > 0
      ? exactLang
      : voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
  const pool = sameLang.length > 0 ? sameLang : voices;
  const hint = VOICE_PROFILE_OPTIONS.find((v) => v.id === voiceId)?.genderHint ?? 'male';

  const femaleRegex = /female|woman|zira|heera|kalpana|priya|veena|lekha|aria|samantha|victoria/i;
  const maleRegex = /male|man|david|ravi|prabhat|mark|daniel|george|rishi/i;
  const preferred = pool.find((v) =>
    hint === 'female' ? femaleRegex.test(v.name) : maleRegex.test(v.name),
  );
  return preferred ?? pool[0] ?? null;
}
