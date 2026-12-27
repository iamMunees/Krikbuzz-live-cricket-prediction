import { isJwtExpired, refreshAccessTokenSingleFlight } from '@/services/authSession';
import type {
  AuthResponse,
  BallAudioCacheEntry,
  BallItem,
  ChatItem,
  CommentaryCacheStats,
  CommentaryLang,
  CommentaryPersonality,
  CommentaryStyle,
  LeaderboardEntry,
  MatchDetail,
  MatchIntelligence,
  ModerationDashboardData,
  PredictionBucket,
  PredictionDistribution,
  PredictionItem,
  TranslatedCommentaryItem,
  UpcomingMatchSummary,
  UserProfileResponse,
  VoiceProfileId,
} from '@/types/cricket';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const isAuthPublicOrRefresh =
    path === '/auth/login' || path === '/auth/signup' || path === '/auth/refresh';
  let activeToken = token ?? null;

  // Proactively rotate expired access tokens before sending guaranteed 401 requests.
  if (activeToken && !isAuthPublicOrRefresh && isJwtExpired(activeToken, 10)) {
    const refreshed = await refreshAccessTokenSingleFlight(activeToken, API_BASE);
    if (refreshed) {
      activeToken = refreshed;
    }
  }

  const executeFetch = (bearer: string | null) => {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Cookie-Auth', '1');
    headers.set('X-Requested-With', 'LiveCricket');
    if (bearer) {
      headers.set('Authorization', `Bearer ${bearer}`);
    }
    return fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers,
      cache: 'no-store',
    });
  };

  let res = await executeFetch(activeToken);

  if (res.status === 401 && activeToken && !isAuthPublicOrRefresh) {
    const refreshed = await refreshAccessTokenSingleFlight(activeToken, API_BASE);
    if (refreshed) {
      res = await executeFetch(refreshed);
    }
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.message === 'string' ? data.message : `Request failed (${res.status})`;
    throw new ApiError(res.status, message, typeof data.code === 'string' ? data.code : undefined);
  }
  return data as T;
}

export const apiClient = {
  signup: (body: { name: string; email: string; password: string }) =>
    apiFetch<AuthResponse>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  logout: (token: string, refreshToken?: string) =>
    apiFetch<{ success: boolean }>(
      '/auth/logout',
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      },
      token,
    ),

  listMatches: async (): Promise<{
    defaultMatchId: string;
    matches: MatchDetail[];
    upcomingMatches: UpcomingMatchSummary[];
  }> => {
    const res = await apiFetch<{
      defaultMatchId?: string;
      matches?: MatchDetail[];
      upcomingMatches?: UpcomingMatchSummary[];
    }>('/matches');
    return {
      defaultMatchId: res.defaultMatchId ?? res.matches?.[0]?.id ?? 'demo',
      matches: Array.isArray(res.matches) ? res.matches : [],
      upcomingMatches: Array.isArray(res.upcomingMatches) ? res.upcomingMatches : [],
    };
  },

  getMatch: async (matchId = 'demo'): Promise<MatchDetail> => {
    const res = await apiFetch<{ match: MatchDetail }>(`/matches/${encodeURIComponent(matchId)}`);
    return res.match;
  },

  getBalls: async (
    matchId = 'demo',
    limit = 30,
    options?: { cycle?: 'current'; order?: 'asc' | 'desc' },
  ): Promise<BallItem[]> => {
    const cycleQ = options?.cycle ? `&cycle=${options.cycle}` : '';
    const orderQ = options?.order ? `&order=${options.order}` : '';
    const res = await apiFetch<{ balls: BallItem[] }>(
      `/matches/${encodeURIComponent(matchId)}/balls?limit=${limit}${cycleQ}${orderQ}`,
    );
    return res.balls;
  },

  getMatchReport: async (
    matchId = 'demo',
  ): Promise<{ report: MatchIntelligence['matchReport']; intelligence: MatchIntelligence }> =>
    apiFetch<{ report: MatchIntelligence['matchReport']; intelligence: MatchIntelligence }>(
      `/matches/${encodeURIComponent(matchId)}/report`,
    ),

  getLeaderboard: async (matchId = 'demo'): Promise<LeaderboardEntry[]> => {
    const res = await apiFetch<{ leaderboard: LeaderboardEntry[] }>(
      `/leaderboard?matchId=${encodeURIComponent(matchId)}`,
    );
    return res.leaderboard;
  },

  submitPrediction: (
    body: { matchId: string; overNumber: number; bucket: PredictionBucket },
    token: string,
  ) =>
    apiFetch<{ prediction: PredictionItem }>(
      '/predictions',
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  getMyPredictions: async (matchId: string, token: string): Promise<PredictionItem[]> => {
    const res = await apiFetch<{ predictions: PredictionItem[] }>(
      `/predictions/me?matchId=${encodeURIComponent(matchId)}`,
      {},
      token,
    );
    return res.predictions;
  },

  getPredictionDistribution: async (
    matchId = 'demo',
    overNumber?: number,
  ): Promise<PredictionDistribution> => {
    const overParam = overNumber !== undefined ? `&overNumber=${overNumber}` : '';
    const res = await apiFetch<PredictionDistribution>(
      `/predictions/distribution?matchId=${encodeURIComponent(matchId)}${overParam}`,
    );
    return {
      overNumber: res.overNumber,
      total: res.total,
      counts: res.counts,
      percentages: res.percentages,
    };
  },

  getChatMessages: async (matchId = 'demo'): Promise<ChatItem[]> => {
    const res = await apiFetch<{ messages: ChatItem[] }>(
      `/chat?matchId=${encodeURIComponent(matchId)}&limit=50`,
    );
    return res.messages;
  },

  postChatMessage: (body: { matchId: string; message: string }, token: string) =>
    apiFetch<{ message: ChatItem }>(
      '/chat',
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  askMatch: (matchId: string, question: string) =>
    apiFetch<{ answer: string; cached: boolean }>(`/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  adminSimulate: (
    body: {
      matchId?: string;
      action: 'step' | 'pause' | 'resume' | 'reset';
      outcome?: 0 | 1 | 2 | 3 | 4 | 6 | 'W';
    },
    token: string,
  ) =>
    apiFetch<Record<string, unknown>>(
      '/admin/simulate',
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  adminMetrics: (token: string) => apiFetch<Record<string, unknown>>('/admin/metrics', {}, token),

  getMyProfile: (token: string) => apiFetch<UserProfileResponse>('/profile/me', {}, token),

  updateMyProfile: (
    body: { name?: string; favoriteTeam?: string | null; incrementMatchesWatched?: number },
    token: string,
  ) =>
    apiFetch<UserProfileResponse>(
      '/profile/me',
      { method: 'PATCH', body: JSON.stringify(body) },
      token,
    ),

  getChatModeration: (token: string) =>
    apiFetch<ModerationDashboardData>('/chat/moderation', {}, token),

  banChatUser: (
    userId: string,
    body: { banMinutes?: number; unban?: boolean; reason?: string },
    token: string,
  ) =>
    apiFetch<{ userId: string; mutedUntil: string | null }>(
      `/chat/users/${encodeURIComponent(userId)}/ban`,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  moderateChatMessage: (
    messageId: string,
    body: { moderationStatus: 'APPROVED' | 'REJECTED'; muteUserMinutes?: number },
    token: string,
  ) =>
    apiFetch<{ message: ChatItem }>(
      `/chat/${encodeURIComponent(messageId)}/moderate`,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  getTranslatedCommentary: (
    matchId: string,
    params: {
      lang: CommentaryLang;
      style: CommentaryStyle;
      personality: CommentaryPersonality;
      limit?: number;
    },
  ) => {
    const qs = new URLSearchParams({
      lang: params.lang,
      style: params.style,
      personality: params.personality,
      limit: String(params.limit ?? 14),
    });
    return apiFetch<{
      items: TranslatedCommentaryItem[];
      cacheStats: CommentaryCacheStats;
    }>(`/matches/${encodeURIComponent(matchId)}/commentary?${qs.toString()}`);
  },

  getBallAudio: (
    matchId: string,
    seq: number,
    params: {
      lang: CommentaryLang;
      style: CommentaryStyle;
      personality: CommentaryPersonality;
      voice: VoiceProfileId;
    },
  ) => {
    const qs = new URLSearchParams({
      lang: params.lang,
      style: params.style,
      personality: params.personality,
      voice: params.voice,
    });
    return apiFetch<{
      cacheHit: boolean;
      audio: BallAudioCacheEntry;
    }>(`/matches/${encodeURIComponent(matchId)}/balls/${seq}/audio?${qs.toString()}`);
  },
};
