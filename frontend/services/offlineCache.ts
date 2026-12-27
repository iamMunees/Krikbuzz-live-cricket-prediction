import type {
  BallItem,
  LeaderboardEntry,
  MatchDetail,
  UpcomingMatchSummary,
} from '@/types/cricket';

const STORAGE_KEY = 'livecricket_offline_snapshot_v1';
const CATALOG_STORAGE_KEY = 'livecricket_offline_catalog_v1';

export interface OfflineSnapshot {
  match: MatchDetail | null;
  balls: BallItem[];
  leaderboard: LeaderboardEntry[];
  cachedAt: string;
}

export interface OfflineCatalogSnapshot {
  defaultMatchId: string;
  matches: MatchDetail[];
  upcomingMatches: UpcomingMatchSummary[];
  cachedAt: string;
}

function getKeyForMatch(matchId?: string): string {
  if (!matchId || matchId === 'demo') return STORAGE_KEY;
  return `${STORAGE_KEY}:${matchId}`;
}

/**
 * Persists latest scorecard, recent balls, and leaderboard for PWA offline mode (M7 TC-10).
 */
export function saveOfflineSnapshot(
  snapshot: Partial<OfflineSnapshot>,
  matchId?: string,
): OfflineSnapshot | null {
  if (typeof window === 'undefined') return null;
  const key = getKeyForMatch(matchId ?? snapshot.match?.id);
  try {
    const existing = loadOfflineSnapshot(matchId ?? snapshot.match?.id);
    const merged: OfflineSnapshot = {
      match: snapshot.match ?? existing?.match ?? null,
      balls: snapshot.balls ?? existing?.balls ?? [],
      leaderboard: snapshot.leaderboard ?? existing?.leaderboard ?? [],
      cachedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(key, JSON.stringify(merged));
    return merged;
  } catch {
    return null;
  }
}

export function loadOfflineSnapshot(matchId?: string): OfflineSnapshot | null {
  if (typeof window === 'undefined') return null;
  const key = getKeyForMatch(matchId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      match: parsed.match ?? null,
      balls: Array.isArray(parsed.balls) ? parsed.balls : [],
      leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard : [],
      cachedAt: typeof parsed.cachedAt === 'string' ? parsed.cachedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveOfflineCatalog(catalog: Omit<OfflineCatalogSnapshot, 'cachedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CATALOG_STORAGE_KEY,
      JSON.stringify({ ...catalog, cachedAt: new Date().toISOString() }),
    );
  } catch {
    // Ignore storage quota issues.
  }
}

export function loadOfflineCatalog(): OfflineCatalogSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineCatalogSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      defaultMatchId: typeof parsed.defaultMatchId === 'string' ? parsed.defaultMatchId : 'demo',
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      upcomingMatches: Array.isArray(parsed.upcomingMatches) ? parsed.upcomingMatches : [],
      cachedAt: typeof parsed.cachedAt === 'string' ? parsed.cachedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function formatOfflineCachedTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
