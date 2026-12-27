'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { API_BASE, apiClient } from '@/services/apiClient';
import {
  AUTH_CHANGED_EVENT,
  AUTH_HINT_KEY,
  clearStoredSession,
  hasAuthSessionHint,
  isJwtExpired,
  readStoredSession,
  refreshAccessTokenSingleFlight,
  writeStoredSession,
  type StoredAuthSession,
} from '@/services/authSession';
import type { AuthResponse, AuthUser } from '@/types/cricket';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isHydrated: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    let active = true;

    const hydrateSession = async () => {
      try {
        const stored = readStoredSession();
        if (stored && !isJwtExpired(stored.token, 15)) {
          if (active) {
            setUser(stored.user);
            setToken(stored.token);
          }
          return;
        }

        if (hasAuthSessionHint() || stored) {
          const freshToken = await refreshAccessTokenSingleFlight(stored?.token ?? null, API_BASE);
          const refreshed = readStoredSession();
          if (active && freshToken && refreshed) {
            setUser(refreshed.user);
            setToken(refreshed.token);
          }
        }
      } finally {
        if (active) setIsHydrated(true);
      }
    };

    void hydrateSession();

    const handleAuthChanged = (event: Event) => {
      const custom = event as CustomEvent<StoredAuthSession | null>;
      setUser(custom.detail?.user ?? null);
      setToken(custom.detail?.token ?? null);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_HINT_KEY) return;
      if (!event.newValue) {
        clearStoredSession();
      } else {
        void refreshAccessTokenSingleFlight(null, API_BASE);
      }
    };

    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const persistSession = useCallback((res: AuthResponse) => {
    const saved = writeStoredSession(res);
    setUser(saved.user);
    setToken(saved.token);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiClient.login({ email, password });
      persistSession(res);
    },
    [persistSession],
  );

  const signup = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await apiClient.signup({ name, email, password });
      persistSession(res);
    },
    [persistSession],
  );

  const logout = useCallback(() => {
    const stored = readStoredSession();
    if (stored?.token && typeof navigator !== 'undefined' && navigator.onLine) {
      void apiClient.logout(stored.token, stored.refreshToken).catch(() => undefined);
    }
    clearStoredSession();
    setUser(null);
    setToken(null);
  }, []);

  const value = useMemo(
    () => ({ user, token, isHydrated, login, signup, logout }),
    [user, token, isHydrated, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
