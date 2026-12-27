import type { AuthResponse, AuthUser } from '@/types/cricket';

export const AUTH_STORAGE_KEY = 'livecricket_auth_session_v1';
export const AUTH_HINT_KEY = 'livecricket_auth_active';
export const AUTH_CHANGED_EVENT = 'livecricket:auth-changed';

export interface StoredAuthSession {
  user: AuthUser;
  token: string;
  refreshToken?: string;
}

let inMemorySession: StoredAuthSession | null = null;
let inFlightRefresh: Promise<string | null> | null = null;

function dispatchAuthChange(session: StoredAuthSession | null): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  if (typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: session }));
  }
}

export function hasAuthSessionHint(): boolean {
  if (inMemorySession) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Reads the in-memory access session (never reads JWT or refresh secrets from localStorage).
 */
export function readStoredSession(): StoredAuthSession | null {
  if (typeof window !== 'undefined') {
    try {
      // Purge any legacy token cache left in localStorage from older releases.
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
  }
  return inMemorySession ? { ...inMemorySession } : null;
}

/**
 * Stores the short-lived access token strictly in memory while refresh stays in an HttpOnly cookie.
 */
export function writeStoredSession(session: AuthResponse | StoredAuthSession): StoredAuthSession {
  const normalized: StoredAuthSession = {
    user: session.user,
    token: session.token,
    ...(typeof session.refreshToken === 'string' && session.refreshToken
      ? { refreshToken: session.refreshToken }
      : {}),
  };
  inMemorySession = normalized;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      window.localStorage.setItem(AUTH_HINT_KEY, '1');
    } catch {
      // Ignore storage quota restrictions gracefully.
    }
    dispatchAuthChange(normalized);
  }
  return { ...normalized };
}

export function clearStoredSession(): void {
  inMemorySession = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      window.localStorage.removeItem(AUTH_HINT_KEY);
    } catch {
      // Ignore storage restrictions.
    }
    dispatchAuthChange(null);
  }
}

/**
 * Decodes JWT expiration client-side (UX/pre-refresh check only; signature stays server-enforced).
 */
export function isJwtExpired(token: string, skewSeconds = 15): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonText =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(jsonText) as { exp?: unknown };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return true;
  }
}

/**
 * Deduplicates concurrent refresh calls using HttpOnly cookie + CSRF header protection.
 */
export async function refreshAccessTokenSingleFlight(
  staleToken: string | null | undefined,
  apiBase: string,
): Promise<string | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    const latest = readStoredSession();
    if (latest?.token && staleToken && latest.token !== staleToken && !isJwtExpired(latest.token, 10)) {
      return latest.token;
    }

    try {
      const res = await fetch(`${apiBase}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Cookie-Auth': '1',
          'X-Requested-With': 'LiveCricket',
        },
        body: JSON.stringify({}),
        cache: 'no-store',
      });

      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          clearStoredSession();
        }
        return null;
      }

      const data = (await res.json()) as AuthResponse;
      if (!data?.token || !data?.user) {
        clearStoredSession();
        return null;
      }

      writeStoredSession(data);
      return data.token;
    } catch {
      // Preserve memory session/hint across transient offline/network drops.
      return null;
    }
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}
