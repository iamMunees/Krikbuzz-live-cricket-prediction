import type { BallEntity, MatchEntity } from './entities/Match';

export type CommentaryLang = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml';
export type CommentaryStyle = 'classic' | 'energetic' | 'funny' | 'professional' | 'kids';
export type CommentaryPersonality =
  'classic-analyst' | 'excited-presenter' | 'calm-radio' | 'energetic-pbp';
export type VoiceProfileId = 'male' | 'female' | 'commentator-1' | 'commentator-2';

export type ImportantVoiceEvent =
  | 'FOUR'
  | 'SIX'
  | 'WICKET'
  | '50_PARTNERSHIP'
  | 'FIFTY'
  | 'HUNDRED'
  | 'HAT_TRICK'
  | 'LAST_OVER'
  | 'MATCH_WON';

export interface LanguageMeta {
  code: CommentaryLang;
  label: string;
  nativeLabel: string;
  bcp47: string;
}

export interface StyleMeta {
  id: CommentaryStyle;
  label: string;
  sample: string;
}

export interface PersonalityMeta {
  id: CommentaryPersonality;
  label: string;
  description: string;
  defaultStyle: CommentaryStyle;
  rateMultiplier: number;
  pitchOffset: number;
}

export interface VoiceProfileMeta {
  id: VoiceProfileId;
  label: string;
  genderHint: 'male' | 'female' | 'any';
  pitch: number;
  rateBias: number;
}

export const COMMENTARY_LANGUAGES: readonly LanguageMeta[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', bcp47: 'en-IN' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', bcp47: 'ta-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', bcp47: 'hi-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', bcp47: 'te-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', bcp47: 'kn-IN' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', bcp47: 'ml-IN' },
] as const;

export const COMMENTARY_STYLES: readonly StyleMeta[] = [
  { id: 'classic', label: 'Classic', sample: 'Excellent shot through the covers.' },
  {
    id: 'energetic',
    label: 'Energetic',
    sample: 'BOOM! That ball disappears to the boundary!',
  },
  { id: 'funny', label: 'Funny', sample: 'The fielder is still searching for that ball!' },
  {
    id: 'professional',
    label: 'Professional',
    sample: 'Crisp execution manipulating the field for clean value.',
  },
  { id: 'kids', label: 'Kids', sample: 'Whoa! That super shot zoomed past everyone!' },
] as const;

export const COMMENTARY_PERSONALITIES: readonly PersonalityMeta[] = [
  {
    id: 'classic-analyst',
    label: 'Classic Analyst',
    description: 'Measured, tactical phrasing focused on shot quality and match state.',
    defaultStyle: 'classic',
    rateMultiplier: 0.96,
    pitchOffset: -0.02,
  },
  {
    id: 'excited-presenter',
    label: 'Excited Sports Presenter',
    description: 'High-energy stadium broadcast delivery for big moments.',
    defaultStyle: 'energetic',
    rateMultiplier: 1.08,
    pitchOffset: 0.05,
  },
  {
    id: 'calm-radio',
    label: 'Calm Radio Broadcaster',
    description: 'Smooth, unhurried audio storytelling ideal for long overs.',
    defaultStyle: 'professional',
    rateMultiplier: 0.9,
    pitchOffset: -0.05,
  },
  {
    id: 'energetic-pbp',
    label: 'Energetic Play-by-Play',
    description: 'Fast-paced delivery-by-delivery call keeping momentum crisp.',
    defaultStyle: 'energetic',
    rateMultiplier: 1.04,
    pitchOffset: 0.03,
  },
] as const;

export const VOICE_PROFILES: readonly VoiceProfileMeta[] = [
  { id: 'male', label: 'Male', genderHint: 'male', pitch: 0.92, rateBias: 1.0 },
  { id: 'female', label: 'Female', genderHint: 'female', pitch: 1.12, rateBias: 1.0 },
  {
    id: 'commentator-1',
    label: 'AI Commentator 1',
    genderHint: 'male',
    pitch: 0.98,
    rateBias: 1.04,
  },
  {
    id: 'commentator-2',
    label: 'AI Commentator 2',
    genderHint: 'female',
    pitch: 1.06,
    rateBias: 0.96,
  },
] as const;

const VALID_LANGS = new Set<string>(COMMENTARY_LANGUAGES.map((l) => l.code));
const VALID_STYLES = new Set<string>(COMMENTARY_STYLES.map((s) => s.id));
const VALID_PERSONALITIES = new Set<string>(COMMENTARY_PERSONALITIES.map((p) => p.id));
const VALID_VOICES = new Set<string>(VOICE_PROFILES.map((v) => v.id));

export function normalizeLang(raw?: string | null): CommentaryLang {
  if (!raw) return 'en';
  const base = raw.toLowerCase().split('-')[0].trim();
  return VALID_LANGS.has(base) ? (base as CommentaryLang) : 'en';
}

export function normalizeStyle(raw?: string | null): CommentaryStyle {
  if (!raw) return 'classic';
  const val = raw.toLowerCase().trim();
  return VALID_STYLES.has(val) ? (val as CommentaryStyle) : 'classic';
}

export function normalizePersonality(raw?: string | null): CommentaryPersonality {
  if (!raw) return 'classic-analyst';
  const val = raw.toLowerCase().trim();
  return VALID_PERSONALITIES.has(val) ? (val as CommentaryPersonality) : 'classic-analyst';
}

export function normalizeVoiceProfile(raw?: string | null): VoiceProfileId {
  if (!raw) return 'male';
  const val = raw.toLowerCase().trim();
  return VALID_VOICES.has(val) ? (val as VoiceProfileId) : 'male';
}

export function getLanguageMeta(code: CommentaryLang): LanguageMeta {
  return COMMENTARY_LANGUAGES.find((l) => l.code === code) ?? COMMENTARY_LANGUAGES[0];
}

export function getPersonalityMeta(id: CommentaryPersonality): PersonalityMeta {
  return COMMENTARY_PERSONALITIES.find((p) => p.id === id) ?? COMMENTARY_PERSONALITIES[0];
}

export function getVoiceProfileMeta(id: VoiceProfileId): VoiceProfileMeta {
  return VOICE_PROFILES.find((v) => v.id === id) ?? VOICE_PROFILES[0];
}

export interface VoiceEventClassification {
  shouldSpeak: boolean;
  eventTag: ImportantVoiceEvent | null;
}

/**
 * Gates voice synthesis strictly to broadcast-worthy key events so routine dots/singles stay text-only.
 */
export function classifyVoiceWorthyEvent(params: {
  ball: BallEntity;
  match?: Pick<MatchEntity, 'innings' | 'innings1Runs' | 'maxOvers' | 'maxWickets'> | null;
  previousBallsAsc?: BallEntity[];
}): VoiceEventClassification {
  const { ball, match, previousBallsAsc = [] } = params;

  // Match won (chase target reached)
  if (
    match &&
    match.innings === 2 &&
    match.innings1Runs > 0 &&
    ball.scoreRuns > match.innings1Runs
  ) {
    return { shouldSpeak: true, eventTag: 'MATCH_WON' };
  }

  // Consecutive wickets -> Hat-trick / Hat-trick ball
  if (ball.wicket) {
    const prevOne = previousBallsAsc[previousBallsAsc.length - 1];
    if (prevOne?.wicket) {
      return { shouldSpeak: true, eventTag: 'HAT_TRICK' };
    }
    return { shouldSpeak: true, eventTag: 'WICKET' };
  }

  // Batter Fifty / Hundred
  if (ball.batsmanName && previousBallsAsc.length > 0) {
    const prevBatterRuns = previousBallsAsc
      .filter((b) => b.batsmanName === ball.batsmanName && !b.wicket)
      .reduce((sum, b) => sum + b.runs, 0);
    const nextBatterRuns = prevBatterRuns + ball.runs;
    if (prevBatterRuns < 100 && nextBatterRuns >= 100) {
      return { shouldSpeak: true, eventTag: 'HUNDRED' };
    }
    if (prevBatterRuns < 50 && nextBatterRuns >= 50) {
      return { shouldSpeak: true, eventTag: 'FIFTY' };
    }
  }

  // 50 Partnership crossing
  if (previousBallsAsc.length > 0) {
    let pRuns = 0;
    for (let i = previousBallsAsc.length - 1; i >= 0; i--) {
      if (previousBallsAsc[i].wicket) break;
      pRuns += previousBallsAsc[i].runs;
    }
    if (pRuns < 50 && pRuns + ball.runs >= 50) {
      return { shouldSpeak: true, eventTag: '50_PARTNERSHIP' };
    }
  }

  if (ball.runs === 6) {
    return { shouldSpeak: true, eventTag: 'SIX' };
  }
  if (ball.runs === 4) {
    return { shouldSpeak: true, eventTag: 'FOUR' };
  }

  // Last over opening delivery
  if (match && ball.over === match.maxOvers - 1 && ball.ball === 1) {
    return { shouldSpeak: true, eventTag: 'LAST_OVER' };
  }

  return { shouldSpeak: false, eventTag: null };
}

/**
 * Generates styled English base commentary line for a delivery when enriching base text or fallback.
 */
export function buildStyledEnglishBase(params: {
  ball: BallEntity;
  style: CommentaryStyle;
  eventTag: ImportantVoiceEvent | null;
}): string {
  const { ball, style, eventTag } = params;
  const batter = ball.batsmanName ?? 'The batter';
  const bowler = ball.bowlerName ?? 'the bowler';

  if (eventTag === 'MATCH_WON') {
    return style === 'energetic'
      ? `IT'S OVER! ${batter} seals a thrilling victory!`
      : style === 'funny'
        ? `Cue the fireworks! ${batter} just ended this match early!`
        : style === 'kids'
          ? `Hooray! ${batter} wins the big game for the team!`
          : `Match won! ${batter} guides the side across the finish line.`;
  }

  if (eventTag === 'HAT_TRICK') {
    return style === 'energetic'
      ? `UNBELIEVABLE! Back-to-back wickets by ${bowler}! Hat-trick alert!`
      : style === 'funny'
        ? `Two in two! Somebody check if ${bowler} has a magnet on that ball!`
        : style === 'kids'
          ? `Wow! Two wickets in a row by ${bowler}!`
          : `Huge moment! ${bowler} strikes again — hat-trick chance coming up.`;
  }

  if (ball.wicket) {
    return style === 'energetic'
      ? `OUT! Huge breakthrough from ${bowler}! ${batter} has to walk!`
      : style === 'funny'
        ? `Timber! ${batter}'s furniture just got rearranged by ${bowler}!`
        : style === 'kids'
          ? `Uh-oh! ${bowler} got ${batter} out!`
          : style === 'professional'
            ? `Wicket! ${bowler} removes ${batter} at ${ball.scoreRuns}/${ball.scoreWickets}.`
            : `Clean breakthrough! ${bowler} dismisses ${batter}.`;
  }

  if (ball.runs === 6) {
    return style === 'energetic'
      ? `BOOM! That ball disappears into the stands! Huge SIX by ${batter}!`
      : style === 'funny'
        ? `The fielder is still searching for that ball! Six runs for ${batter}!`
        : style === 'kids'
          ? `Kaboom! ${batter} smashed it way over the fence for SIX!`
          : style === 'professional'
            ? `Six runs. ${batter} clears the boundary cleanly off ${bowler}.`
            : `Magnificent strike from ${batter} — six runs all the way!`;
  }

  if (ball.runs === 4) {
    return style === 'energetic'
      ? `CRACKING SHOT! Racing away for FOUR! ${batter} on fire!`
      : style === 'funny'
        ? `No need to run! Even a scooter couldn't catch that four!`
        : style === 'kids'
          ? `Zoom! ${batter} zipped the ball to the rope for FOUR!`
          : style === 'professional'
            ? `Four runs. ${batter} pierces the infield off ${bowler}.`
            : `What a beautiful cover drive! Four runs.`;
  }

  if (ball.runs === 0) {
    return style === 'funny'
      ? `Dot ball! ${batter} politely says no thanks to ${bowler}.`
      : style === 'kids'
        ? `Safe block! No runs on that ball.`
        : style === 'energetic'
          ? `Tight delivery! Pressure builds with a dot ball from ${bowler}.`
          : `Good length from ${bowler}, dot ball.`;
  }

  return style === 'funny'
    ? `${batter} taps it for ${ball.runs} and sprints like lunch is closing!`
    : style === 'kids'
      ? `Nice running! ${batter} adds ${ball.runs} run${ball.runs > 1 ? 's' : ''}!`
      : style === 'energetic'
        ? `Quick ${ball.runs} run${ball.runs > 1 ? 's' : ''} — keeping the scoreboard ticking!`
        : `${batter} works ${bowler} away for ${ball.runs} run${ball.runs > 1 ? 's' : ''}.`;
}

type OutcomeBucket = 'W' | '6' | '4' | '0' | 'R' | 'HT' | 'WON';

const NATIVE_TEMPLATES: Record<
  Exclude<CommentaryLang, 'en'>,
  Record<OutcomeBucket, Record<CommentaryStyle, string>>
> = {
  ta: {
    '4': {
      classic: 'அற்புதமான கவர் டிரைவ்! நான்கு ரன்கள் கிடைத்துள்ளன.',
      energetic: 'பூம்! பந்து பவுண்டரி கோட்டைத் தாண்டுகிறது! சூப்பர் நான்கு!',
      funny: 'பீல்டர் இன்னும் அந்த பந்தைத் தேடிக் கொண்டிருக்கிறார்! நான்கு!',
      professional: 'துல்லியமான ஷாட். பந்து இடைவெளியில் சென்று நான்கு ரன்கள்.',
      kids: 'வாவ்! பந்து வேகமாக ஓடி நான்கு ரன்கள் கிடைத்தது!',
    },
    '6': {
      classic: 'அபாரமான சிக்ஸர்! மைதானத்தைத் தாண்டிச் சென்றது.',
      energetic: 'அதிர்ச்சி! வானத்தைத் தொட்ட மிகப்பெரிய சிக்ஸர்!',
      funny: 'அந்த பந்தை டிக்கெட் இல்லாமல் கேலரிக்கு அனுப்பிவிட்டார்! சிக்ஸர்!',
      professional: 'அருமையான டைமிங். சுத்தமான ஆறு ரன்கள்.',
      kids: 'கபூம்! பந்து உயரே பறந்து ஆறு ரன்கள்!',
    },
    W: {
      classic: 'விக்கெட்! சிறந்த பந்துவீச்சால் திருப்புமுனை.',
      energetic: 'அவுட்! பெரிய விக்கெட்! ஆட்டத்தில் பரபரப்பு!',
      funny: 'அவ்வளவுதான்! பேட்டர் பெவிலியனுக்கு நடைபயணம்!',
      professional: 'முக்கிய விக்கெட் விழுந்தது. அழுத்தம் அதிகரித்துள்ளது.',
      kids: 'அவுட்! பந்துவீச்சாளர் அருமையாக விக்கெட் எடுத்தார்!',
    },
    '0': {
      classic: 'நல்ல நீளமான பந்து, ரன் இல்லை.',
      energetic: 'கட்டுக்கோப்பான பந்து! டாட் பால் மூலம் அழுத்தம்!',
      funny: 'அமைதியாக தடுத்தார்! இந்த பந்துக்கு ரன் விடுமுறை!',
      professional: 'சிறந்த பந்துவீச்சு. ரன் வாய்ப்பு இல்லை.',
      kids: 'நல்ல தடுப்பாட்டம்! இந்த பந்தில் ரன் இல்லை.',
    },
    R: {
      classic: 'எளிதாக ஸ்ட்ரைக் மாற்றி ரன் சேர்த்தனர்.',
      energetic: 'வேகமான ஓட்டம்! ஸ்கோர்போர்டு நகர்கிறது!',
      funny: 'உணவு இடைவேளை போல் வேகமாக ஓடி ரன் எடுத்தார்கள்!',
      professional: 'புத்திசாலித்தனமான சிங்கிள். ஸ்கோர் சீராக உயர்கிறது.',
      kids: 'நல்ல ஓட்டம்! குழுவிற்கு மேலும் ரன்கள் கிடைத்தன!',
    },
    HT: {
      classic: 'தொடர்ச்சியாக இரண்டு விக்கெட்டுகள்! ஹாட்ரிக் வாய்ப்பு!',
      energetic: 'நம்ப முடியவில்லை! ஹாட்ரிக் பந்து வருகிறது!',
      funny: 'இரண்டு பந்தில் இரண்டு விக்கெட்! மாயம் நடக்கிறதா?',
      professional: 'தொடர் விக்கெட்டுகளால் ஆட்டம் திரும்பியுள்ளது.',
      kids: 'அடேங்கப்பா! தொடர்ந்து இரண்டு விக்கெட்டுகள்!',
    },
    WON: {
      classic: 'போட்டி வெற்றி! அற்புதமான ஆட்டம்!',
      energetic: 'வெற்றி! மைதானம் முழுவதும் கொண்டாட்டம்!',
      funny: 'ஆட்டம் முடிந்தது! பட்டாசு வெடிக்கத் தயார்!',
      professional: 'சிறந்த சேசிங் மூலம் இலக்கை எட்டி வெற்றி.',
      kids: 'ஜாலி! அணி போட்டியில் வெற்றி பெற்றுவிட்டது!',
    },
  },
  hi: {
    '4': {
      classic: 'शानदार कवर ड्राइव! बेहतरीन चौका!',
      energetic: 'धमाका! गेंद बिजली की तरह बाउंड्री पार — चार रन!',
      funny: 'फील्डर अभी भी गेंद को ढूंढ रहा है! शानदार चौका!',
      professional: 'सटीक प्लेसमेंट, आसानी से चार रन मिले।',
      kids: 'वाह! गेंद दौड़ती हुई चार रन के लिए गई!',
    },
    '6': {
      classic: 'अद्भुत छक्का! गेंद सीधे दर्शकों के बीच गई।',
      energetic: 'बूम! गेंद हवा में गायब — गगनचुंबी छक्का!',
      funny: 'बिना टिकट गेंद स्टेडियम पार! छह रन!',
      professional: 'शानदार टाइमिंग और पूरा संपर्क, छह रन।',
      kids: 'कबूम! गेंद बाउंड्री के ऊपर से छह रन!',
    },
    W: {
      classic: 'विकेट! गेंदबाज ने शानदार सफलता दिलाई।',
      energetic: 'आउट! बड़ा विकेट! मैच का रुख बदल गया!',
      funny: 'डंडे बिखर गए! बल्लेबाज पवेलियन की ओर!',
      professional: 'महत्वपूर्ण साझेदारी टूटी, दबाव बढ़ गया है।',
      kids: 'आउट! गेंदबाज ने शानदार विकेट लिया!',
    },
    '0': {
      classic: 'अच्छी लाइन की गेंद, कोई रन नहीं।',
      energetic: 'सटीक डॉट बॉल! बल्लेबाज पर दबाव बढ़ा!',
      funny: 'इस गेंद ने तो बस नमस्ते करके वापस भेज दिया!',
      professional: 'नियंत्रित गेंदबाजी, रन बनाने का मौका नहीं।',
      kids: 'बढ़िया बचाव! कोई रन नहीं बना।',
    },
    R: {
      classic: 'आसानी से स्ट्राइक रोटेट कर रन लिया।',
      energetic: 'तेज़ दौड़! स्कोरबोर्ड लगातार चल रहा है!',
      funny: 'तेज़ भागकर रन पूरा, मानो लंच बंद हो रहा हो!',
      professional: 'समझदारी भरी बल्लेबाजी, स्ट्राइक बदला गया।',
      kids: 'शाबाश! दौड़कर अच्छे रन जोड़े!',
    },
    HT: {
      classic: 'लगातार दो विकेट! अब हैट्रिक का सुनहरा मौका!',
      energetic: 'अविश्वसनीय! हैट्रिक बॉल आ रही है!',
      funny: 'दो गेंद, दो विकेट! गेंद में चुंबक लगा है क्या?',
      professional: 'लगातार झटकों से मैच पूरी तरह पलट गया।',
      kids: 'वाह! लगातार दो विकेट मिल गए!',
    },
    WON: {
      classic: 'मैच जीत लिया! शानदार प्रदर्शन!',
      energetic: 'जीत का धमाका! स्टेडियम में जश्न!',
      funny: 'खेल खत्म! अब जश्न और मिठाई की बारी!',
      professional: 'लक्ष्य को संयम से हासिल कर जीत दर्ज की।',
      kids: 'हुर्रे! टीम ने बड़ा मैच जीत लिया!',
    },
  },
  te: {
    '4': {
      classic: 'అద్భుతమైన కవర్ డ్రైవ్! నాలుగు పరుగులు.',
      energetic: 'బూమ్! బంతి బౌండరీ దాటింది! సూపర్ ఫోర్!',
      funny: 'ఫీల్డర్ ఇంకా ఆ బంతిని వెతుకుతూనే ఉన్నాడు! ఫోర్!',
      professional: 'చక్కటి గ్యాప్ ఎంచుకుని నాలుగు పరుగులు సాధించారు.',
      kids: 'వావ్! బంతి వేగంగా ఫోర్ కోసం వెళ్లింది!',
    },
    '6': {
      classic: 'అద్భుతమైన సిక్సర్! స్టాండ్స్‌లో పడింది.',
      energetic: 'భారీ సిక్సర్! బంతి ఆకాశంలోకి మాయమైంది!',
      funny: 'టికెట్ లేకుండా బంతి గ్యాలరీకి వెళ్లిపోయింది! సిక్స్!',
      professional: 'అద్భుతమైన టైమింగ్, స్పష్టమైన ఆరు పరుగులు.',
      kids: 'కబూమ్! బంతి పైకి ఎగిరి సిక్స్!',
    },
    W: {
      classic: 'వికెట్! బౌలర్ అద్భుత విజయం సాధించాడు.',
      energetic: 'అవుట్! భారీ వికెట్! మ్యాచ్ మలుపు తిరిగింది!',
      funny: 'వికెట్లు చెదిరిపోయాయి! బ్యాటర్ పెవిలియన్ వైపు!',
      professional: 'కీలక వికెట్ పడింది, ఒత్తిడి పెరిగింది.',
      kids: 'అవుట్! బౌలర్ సూపర్ వికెట్ తీశాడు!',
    },
    '0': {
      classic: 'మంచి బంతి, పరుగు రాలేదు.',
      energetic: 'కచ్చితమైన డాట్ బాల్! ఒత్తిడి పెరుగుతోంది!',
      funny: 'ఈ బంతికి రన్ సెలవు తీసుకుంది!',
      professional: 'నియంత్రణతో కూడిన బౌలింగ్, పరుగు లేదు.',
      kids: 'మంచి డిఫెన్స్! పరుగు లేదు.',
    },
    R: {
      classic: 'సులభంగా స్ట్రైక్ మార్చి పరుగు తీశారు.',
      energetic: 'వేగవంతమైన పరుగు! స్కోరుబోర్డు కదులుతోంది!',
      funny: 'లంచ్ టైమ్ అయిపోతున్నట్టుగా పరిగెత్తారు!',
      professional: 'తెలివైన సింగిల్, ఆట సాఫీగా సాగుతోంది.',
      kids: 'చక్కటి పరుగు! మరిన్ని పరుగులు వచ్చాయి!',
    },
    HT: {
      classic: 'వరుసగా రెండు వికెట్లు! హ్యాట్రిక్ అవకాశం!',
      energetic: 'నమ్మలేని క్షణం! హ్యాట్రిక్ బాల్ రెడీ!',
      funny: 'రెండు బంతుల్లో రెండు వికెట్లు! మ్యాజిక్ జరుగుతోందా?',
      professional: 'వరుస వికెట్లతో మ్యాచ్ పూర్తిగా మారింది.',
      kids: 'వావ్! వరుసగా రెండు వికెట్లు!',
    },
    WON: {
      classic: 'మ్యాచ్ విజయం! అద్భుతమైన ప్రదర్శన!',
      energetic: 'గెలుపు! స్టేడియం మొత్తం సంబరాలు!',
      funny: 'మ్యాచ్ పూర్తయింది! పటాకులు సిద్ధం!',
      professional: 'చక్కటి ఛేజింగ్‌తో లక్ష్యాన్ని చేరుకుని విజయం.',
      kids: 'హూర్రే! టీమ్ గెలిచేసింది!',
    },
  },
  kn: {
    '4': {
      classic: 'ಅದ್ಭುತ ಕವರ್ ಡ್ರೈವ್! ನಾಲ್ಕು ರನ್‌ಗಳು.',
      energetic: 'ಬೂಮ್! ಚೆಂಡು ಬೌಂಡರಿ ದಾಟಿತು! ಸೂಪರ್ ಫೋರ್!',
      funny: 'ಫೀಲ್ಡರ್ ಇನ್ನೂ ಚೆಂಡನ್ನು ಹುಡುಕುತ್ತಿದ್ದಾರೆ! ನಾಲ್ಕು ರನ್!',
      professional: 'ನಿಖರವಾದ ಹೊಡೆತ, ಸುಲಭವಾಗಿ ನಾಲ್ಕು ರನ್.',
      kids: 'ವಾವ್! ಚೆಂಡು ವೇಗವಾಗಿ ಓಡಿ ನಾಲ್ಕು ರನ್ ಆಯಿತು!',
    },
    '6': {
      classic: 'ಭರ್ಜರಿ ಸಿಕ್ಸರ್! ನೇರವಾಗಿ ಗ್ಯಾಲರಿಗೆ ಹೋಯಿತು.',
      energetic: 'ಮಹಾ ಸಿಕ್ಸರ್! ಚೆಂಡು ಕಣ್ಣಿಂದ ಮರೆಯಾಯಿತು!',
      funny: 'ಟಿಕೆಟ್ ಇಲ್ಲದೆ ಚೆಂಡು ಸ್ಟ್ಯಾಂಡ್‌ಗೆ ಹಾರಿತು! ಸಿಕ್ಸ್!',
      professional: 'ಅತ್ಯುತ್ತಮ ಟೈಮಿಂಗ್, ಆರು ರನ್‌ಗಳು.',
      kids: 'ಕಬೂಮ್! ಚೆಂಡು ಆಕಾಶಕ್ಕೆ ಹಾರಿ ಆರು ರನ್!',
    },
    W: {
      classic: 'ವಿಕೆಟ್! ಬೌಲರ್ ಉತ್ತಮ ಯಶಸ್ಸು ಪಡೆದರು.',
      energetic: 'ಔಟ್! ದೊಡ್ಡ ವಿಕೆಟ್! ಪಂದ್ಯ ತಿರುವು ಪಡೆದಿದೆ!',
      funny: 'ಸ್ಟಂಪ್ಸ್ ಹಾರಿದವು! ಬ್ಯಾಟರ್ ಪೆವಿಲಿಯನ್‌ಗೆ!',
      professional: 'ಪ್ರಮುಖ ವಿಕೆಟ್ ಪತನ, ಒತ್ತಡ ಹೆಚ್ಚಿದೆ.',
      kids: 'ಔಟ್! ಬೌಲರ್ ಸೂಪರ್ ವಿಕೆಟ್ ಪಡೆದರು!',
    },
    '0': {
      classic: 'ಒಳ್ಳೆಯ ಬಾಲ್, ಯಾವುದೇ ರನ್ ಇಲ್ಲ.',
      energetic: 'ನಿಖರ ಡಾಟ್ ಬಾಲ್! ಒತ್ತಡ ಹೆಚ್ಚುತ್ತಿದೆ!',
      funny: 'ಈ ಬಾಲಿಗೆ ರನ್ ರಜೆ ತೆಗೆದುಕೊಂಡಿದೆ!',
      professional: 'ಶಿಸ್ತುಬದ್ಧ ಬೌಲಿಂಗ್, ರನ್ ಅವಕಾಶವಿಲ್ಲ.',
      kids: 'ಒಳ್ಳೆಯ ರಕ್ಷಣೆ! ರನ್ ಇಲ್ಲ.',
    },
    R: {
      classic: 'ಸುಲಭವಾಗಿ ಸ್ಟ್ರೈಕ್ ಬದಲಾಯಿಸಿ ರನ್ ಗಳಿಸಿದರು.',
      energetic: 'ವೇಗದ ಓಟ! ಸ್ಕೋರ್‌ಬೋರ್ಡ್ ಓಡುತ್ತಿದೆ!',
      funny: 'ಊಟದ ಸಮಯ ಮುಗಿಯುತ್ತಿರುವಂತೆ ಓಡಿದರು!',
      professional: 'ಜಾಣ್ಮೆಯ ಸಿಂಗಲ್ ರನ್, ಇನ್ನಿಂಗ್ಸ್ ಸ್ಥಿರವಾಗಿದೆ.',
      kids: 'ಚೆನ್ನಾಗಿ ಓಡಿದರು! ರನ್ ಸೇರಿದೆ!',
    },
    HT: {
      classic: 'ಸತತ ಎರಡು ವಿಕೆಟ್! ಹ್ಯಾಟ್ರಿಕ್ ಅವಕಾಶ!',
      energetic: 'ಅದ್ಭುತ! ಹ್ಯಾಟ್ರಿಕ್ ಬಾಲ್ ಬರುತ್ತಿದೆ!',
      funny: 'ಎರಡು ಬಾಲ್ ಎರಡು ವಿಕೆಟ್! ಇದು ಮ್ಯಾಜಿಕ್!',
      professional: 'ಸತತ ವಿಕೆಟ್‌ಗಳಿಂದ ಪಂದ್ಯ ಬದಲಾಗಿದೆ.',
      kids: 'ವಾವ್! ಸತತ ಎರಡು ವಿಕೆಟ್‌ಗಳು!',
    },
    WON: {
      classic: 'ಪಂದ್ಯ ಗೆಲುವು! ಶ್ರೇಷ್ಠ ಪ್ರದರ್ಶನ!',
      energetic: 'ಗೆಲುವು! ಮೈದಾನದಲ್ಲಿ ಸಂಭ್ರಮ!',
      funny: 'ಆಟ ಮುಗಿಯಿತು! ಸಿಹಿ ಹಂಚುವ ಸಮಯ!',
      professional: 'ಸಮತೋಲಿತ ಆಟದಿಂದ ಗುರಿ ತಲುಪಿ ಜಯ.',
      kids: 'ಹುರ್ರೇ! ತಂಡ ಗೆದ್ದಿತು!',
    },
  },
  ml: {
    '4': {
      classic: 'മനോഹരമായ കവർ ഡ്രൈവ്! നാല് റൺസ്.',
      energetic: 'ബൂം! പന്ത് ബൗണ്ടറി കടന്നു! കിടിലൻ ഫോർ!',
      funny: 'ഫീൽഡർ ഇപ്പോഴും ആ പന്ത് തിരയുകയാണ്! നാല് റൺസ്!',
      professional: 'കൃത്യമായ ഷോട്ട്, നാല് റൺസ് സ്വന്തമാക്കി.',
      kids: 'വൗ! പന്ത് വേഗം ഓടി ഫോർ ആയി!',
    },
    '6': {
      classic: 'ഗംഭീര സിക്സർ! പന്ത് ഗാലറിയിൽ എത്തി.',
      energetic: 'വമ്പൻ സിക്സർ! പന്ത് ആകാശത്തേക്ക് പറന്നു!',
      funny: 'ടിക്കറ്റ് ഇല്ലാതെ പന്ത് ഗാലറിയിലേക്ക്! സിക്സ്!',
      professional: 'മികച്ച ടൈമിംഗിലൂടെ ആറ് റൺസ്.',
      kids: 'കബൂം! പന്ത് ഉയർന്നു പറന്ന് സിക്സർ!',
    },
    W: {
      classic: 'വിക്കറ്റ്! ബൗളർക്ക് നിർണായക നേട്ടം.',
      energetic: 'ഔട്ട്! വലിയ വിക്കറ്റ്! കളി മാറിമറിയുന്നു!',
      funny: 'സ്റ്റമ്പുകൾ പറന്നു! ബാറ്റർ പവലിയനിലേക്ക്!',
      professional: 'പ്രധാന വിക്കറ്റ് വീണു, സമ്മർദ്ദം വർധിച്ചു.',
      kids: 'ഔട്ട്! ബൗളർ അടിപൊളി വിക്കറ്റ് നേടി!',
    },
    '0': {
      classic: 'നല്ല പന്ത്, റൺസൊന്നുമില്ല.',
      energetic: 'കൃത്യമായ ഡോട്ട് ബോൾ! സമ്മർദ്ദം ഉയരുന്നു!',
      funny: 'ഈ പന്തിന് റൺസ് അവധിയാണ്!',
      professional: 'നിയന്ത്രിതമായ ബൗളിംഗ്, റൺസിന് അവസരമില്ല.',
      kids: 'നല്ല പ്രതിരോധം! റൺ ഇല്ല.',
    },
    R: {
      classic: 'എളുപ്പത്തിൽ സ്ട്രൈക്ക് മാറ്റി റൺസ് നേടി.',
      energetic: 'വേഗത്തിലുള്ള ഓട്ടം! സ്കോർ ഉയരുന്നു!',
      funny: 'ഊണിന്റെ സമയം തീരാറായതുപോലെ ഓടി!',
      professional: 'ബുദ്ധിപരമായ സിംഗിൾ, കളി മുന്നോട്ട്.',
      kids: 'നന്നായി ഓടി! കൂടുതൽ റൺസ് ലഭിച്ചു!',
    },
    HT: {
      classic: 'തുടർച്ചയായി രണ്ട് വിക്കറ്റുകൾ! ഹാട്രിക് അവസരം!',
      energetic: 'അവിശ്വസನീയം! ഹാട്രിക് ബോൾ എത്തുന്നു!',
      funny: 'രണ്ട് പന്തിൽ രണ്ട് വിക്കറ്റ്! മാജിക് നടക്കുകയാണോ?',
      professional: 'തുടർ വിക്കറ്റുകൾ കളിയുടെ ഗതി മാറ്റി.',
      kids: 'വൗ! തുടർച്ചയായി രണ്ട് വിക്കറ്റുകൾ!',
    },
    WON: {
      classic: 'മത്സരം ജയിച്ചു! ഉജ്ജ്വല പ്രകടനം!',
      energetic: 'വിജയം! സ്റ്റേഡിയത്തിൽ വൻ ആഘോഷം!',
      funny: 'കളി കഴിഞ്ഞു! പായസം വെക്കാം!',
      professional: 'കൃത്യമായ ചേസിംഗിലൂടെ ലക്ഷ്യം നേടി.',
      kids: 'ഹൂറേ! ടീം വിജയിച്ചു!',
    },
  },
};

/**
 * Translates base English commentary deterministically using native-script templates when
 * external LLM translation is unavailable or running in mock/offline mode.
 */
export function buildNativeTemplateTranslation(params: {
  ball: BallEntity;
  lang: Exclude<CommentaryLang, 'en'>;
  style: CommentaryStyle;
  eventTag: ImportantVoiceEvent | null;
}): string {
  const { ball, lang, style, eventTag } = params;
  const bucket: OutcomeBucket =
    eventTag === 'MATCH_WON'
      ? 'WON'
      : eventTag === 'HAT_TRICK'
        ? 'HT'
        : ball.wicket
          ? 'W'
          : ball.runs === 6
            ? '6'
            : ball.runs === 4
              ? '4'
              : ball.runs === 0
                ? '0'
                : 'R';

  return NATIVE_TEMPLATES[lang][bucket][style];
}

/**
 * Builds compact single-pass translation prompt so base English commentary is generated once
 * and translated cheaply across all 6 languages.
 */
export function buildTranslationPrompt(params: {
  englishBase: string;
  targetLang: Exclude<CommentaryLang, 'en'>;
  style: CommentaryStyle;
  personality: CommentaryPersonality;
}): { systemPrompt: string; userPrompt: string } {
  const langMeta = getLanguageMeta(params.targetLang);
  const pMeta = getPersonalityMeta(params.personality);
  return {
    systemPrompt: `You translate cricket broadcast commentary from English into natural ${langMeta.label} (${langMeta.nativeLabel}). Preserve cricket meaning, keep it under 18 words, single sentence, NO quotes, style=${params.style}, broadcaster tone=${pMeta.label}. Never imitate any real person.`,
    userPrompt: `Translate into ${langMeta.label}: ${params.englishBase}`,
  };
}
