export type UserRole = 'fan' | 'admin';
export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'OPEN' | 'LOCKED' | 'SCORED';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  refreshToken?: string;
  user: AuthUser;
}

export interface BattingStat {
  playerName: string;
  teamCode?: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface BowlingStat {
  bowlerName: string;
  teamCode?: string;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface MatchPlayer {
  playerName: string;
  teamCode: string;
  teamName: string;
  role: string;
  battingOrder: number | null;
  isCaptain: boolean;
}

export interface InningsSummary {
  innings: number;
  highlights: string[];
  summaryText: string;
}

export interface PredictionDistribution {
  overNumber: number;
  total: number;
  counts: Record<PredictionBucket, number>;
  percentages: Record<PredictionBucket, number>;
}

export interface LiveMatchMlInsights {
  modelName: string;
  dataset: string;
  trainedOnMatches: number;
  trainingScope?: string;
  calibrationNote?: string;
  projectedTotal: number;
  projectedRange: { low: number; high: number };
  nextOverNumber: number | null;
  recommendedBucket: PredictionBucket | null;
  bucketProbabilities: Record<PredictionBucket, number>;
  runsLast5: number;
  wicketsLast5: number;
  projectedScoreMae: number;
  bucketModelAccuracy: number;
}

export interface TeamIdentity {
  code: string;
  name: string;
  accentColor: string;
}

export interface UpcomingMatchSummary {
  id: string;
  status: 'UPCOMING';
  title: string;
  shortTitle: string;
  competition: string;
  venue: string;
  format: string;
  homeTeam: TeamIdentity;
  awayTeam: TeamIdentity;
  scheduledAt: string;
  startTimeLabel: string;
  battingLineup: string[];
  bowlingAttack: string[];
}

export interface MatchIntelligence {
  momentum: {
    rating: 'Strong' | 'Steady' | 'Under Pressure';
    battingTeamCode: string;
    battingTeamName: string;
    score: number;
    reasons: string[];
  };
  winningMomentum: {
    teamCode: string;
    teamName: string;
    probability: number;
    reason: string;
  };
  winProbability: {
    battingTeamCode: string;
    bowlingTeamCode: string;
    battingTeamWinPct: number;
    bowlingTeamWinPct: number;
    currentRunRate: number;
    requiredRunRate: number | null;
    explanation: string;
  };
  partnership: {
    striker: string;
    nonStriker: string;
    runs: number;
    balls: number;
    runRate: number;
    milestoneNext: number;
  };
  playerForm: Array<{
    playerName: string;
    role: 'striker' | 'nonStriker' | 'batter';
    lastFiveBalls: Array<{
      seq: number;
      label: string;
      runs: number;
      wicket: boolean;
      boundary: boolean;
    }>;
    formBlocks: Array<'hot' | 'good' | 'neutral' | 'out'>;
    runsInLast5: number;
    trendLabel: string;
  }>;
  matchEvents: Array<{
    id: string;
    seq: number;
    overBall: string;
    type: string;
    badge: string;
    title: string;
    detail: string;
    tone: 'positive' | 'warning' | 'danger' | 'info';
  }>;
  turningPointAlert: {
    id: string;
    seq: number;
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'critical';
  } | null;
  ballComparison: {
    currentOverNumber: number;
    currentOverBalls: Array<{
      seq: number;
      overBall: string;
      label: string;
      runs: number;
      wicket: boolean;
      extraType: string;
    }>;
    currentOverRuns: number;
    previousOverNumber: number | null;
    previousOverBalls: Array<{
      seq: number;
      overBall: string;
      label: string;
      runs: number;
      wicket: boolean;
      extraType: string;
    }>;
    previousOverRuns: number;
    deltaRuns: number;
  };
  matchStats: {
    legalBalls: number;
    totalRuns: number;
    dotBalls: number;
    dotPct: number;
    boundaries: number;
    boundaryRuns: number;
    boundaryPct: number;
    singlesAndTwos: number;
    singlesPct: number;
    strikeRotationPct: number;
    wickets: number;
    currentRunRate: number;
    runRateByOver: Array<{
      over: number;
      runs: number;
      cumulativeRuns: number;
      runRate: number;
      wickets: number;
    }>;
  };
  wagonWheel: {
    note: string;
    totalRuns: number;
    sectors: Array<{
      zone: 'Left' | 'Right' | 'Straight' | 'Behind';
      label: string;
      runs: number;
      shots: number;
      fours: number;
      sixes: number;
      sharePct: number;
    }>;
  };
  pitchHeatMap: {
    note: string;
    offSideBalls: number;
    legSideBalls: number;
    middleBalls: number;
    zones: Array<{
      id: string;
      side: 'Off Side' | 'Middle' | 'Leg Side';
      length: 'Yorker' | 'Full' | 'Good' | 'Short';
      balls: number;
      runs: number;
      wickets: number;
      dots: number;
    }>;
  };
  matchReport: {
    headline: string;
    summary: string;
    keyMoments: string[];
    topBatter: {
      playerName: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      strikeRate: number;
    } | null;
    topBowler: {
      bowlerName: string;
      overs: string;
      runsConceded: number;
      wickets: number;
      economy: number;
    } | null;
    turningPoint: string;
    winningReason: string;
    generatedAt: string;
  };
}

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface UserProfileResponse {
  profile: {
    id: string;
    name: string;
    email: string;
    role: string;
    favoriteTeam: string | null;
    matchesWatched: number;
    totalPoints: number;
    totalPredictions: number;
    scoredPredictions: number;
    correctPredictions: number;
    predictionAccuracy: number;
    chatMessagesCount: number;
    currentStreak: number;
    memberSince: string;
  };
  achievements: AchievementBadge[];
  recentPredictions: Array<{
    id: string;
    matchId: string;
    innings: number;
    overNumber: number;
    bucket: string;
    status: string;
    points: number;
    createdAt: string;
  }>;
  availableTeams: Array<{ code: string; name: string }>;
}

export interface ModerationDashboardData {
  blockedMessages: Array<{
    id: string;
    matchId: string;
    userId: string;
    userName: string | null;
    message: string;
    reason: string;
    eventType: string;
    createdAt: string;
  }>;
  spamUsers: Array<{
    userId: string;
    userName: string;
    incidents: number;
    lastReason: string;
    lastSeenAt: string;
  }>;
  reportedMessages: Array<ChatItem & { userId?: string; moderationStatus?: string; reportedCount?: number }>;
  bannedUsers: Array<{
    id: string;
    name: string;
    email: string;
    mutedUntil: string | null;
  }>;
}

export interface MatchDetail {
  id: string;
  status: 'LIVE' | 'INNINGS_BREAK' | 'FINISHED' | 'UPCOMING';
  dataSource?: string;
  title?: string;
  shortTitle?: string;
  competition?: string;
  venue?: string;
  format?: string;
  homeTeam?: TeamIdentity;
  awayTeam?: TeamIdentity;
  ballIntervalMs?: number;
  scheduledAt?: string;
  startTimeLabel?: string;
  matchCycle: number;
  innings: number;
  innings1Runs: number;
  innings1Wickets: number;
  runs: number;
  wickets: number;
  overs: string;
  overNumber: number;
  ballNumber: number;
  currentBatsman: string;
  nonStriker: string;
  currentBowler: string;
  partnershipRuns: number;
  partnershipBalls: number;
  maxOvers: number;
  maxWickets: number;
  onlineFans?: number;
  updatedAt: string;
  battingStats?: BattingStat[];
  bowlingStats?: BowlingStat[];
  inningsSummaries?: InningsSummary[];
  players?: MatchPlayer[];
  mlInsights?: LiveMatchMlInsights;
  intelligence?: MatchIntelligence;
  battingLineup?: string[];
  bowlingAttack?: string[];
}

export interface BallItem {
  id?: string;
  matchId?: string;
  matchCycle?: number;
  seq: number;
  sourceEventId?: string | null;
  innings?: number;
  over: number;
  ball: number;
  runs: number;
  extras?: number;
  extraType?: string;
  isLegalDelivery?: boolean;
  wicket: boolean;
  dismissalType?: string | null;
  batsmanName?: string | null;
  bowlerName?: string | null;
  scoreRuns: number;
  scoreWickets: number;
  commentary?: string | null;
  timestamp?: string;
}

export interface PredictionItem {
  id: string;
  overNumber: number;
  innings: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  points: number;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  correctPredictions: number;
}

export interface ChatItem {
  id: string;
  user: string;
  text: string;
  createdAt: string;
}

export interface ReplayBannerInfo {
  count: number;
  fromSeq: number;
  toSeq: number;
}

export type SocketConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export type CommentaryLang = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml';
export type CommentaryStyle = 'classic' | 'energetic' | 'funny' | 'professional' | 'kids';
export type CommentaryPersonality =
  | 'classic-analyst'
  | 'excited-presenter'
  | 'calm-radio'
  | 'energetic-pbp';
export type VoiceProfileId = 'male' | 'female' | 'commentator-1' | 'commentator-2';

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
  eventTag: string | null;
  translatedBy: 'cache' | 'ai-translate' | 'native-template' | 'base-en';
}

export interface CommentaryCacheStats {
  translationEntries: number;
  audioEntries: number;
  translationHits: number;
  translationMisses: number;
  audioHits: number;
  audioMisses: number;
}

export interface BallAudioCacheEntry {
  cacheKey: string;
  seq: number;
  lang: CommentaryLang;
  bcp47: string;
  style: CommentaryStyle;
  personality: CommentaryPersonality;
  voice: VoiceProfileId;
  text: string;
  shouldSpeak: boolean;
  eventTag: string | null;
  pitch: number;
  rateBias: number;
  audioMode: 'mpeg-cached' | 'browser-tts-cached';
  audioBase64?: string;
}
