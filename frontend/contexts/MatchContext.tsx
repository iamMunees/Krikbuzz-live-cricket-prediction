'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { apiClient } from '@/services/apiClient';
import { loadOfflineCatalog, saveOfflineCatalog } from '@/services/offlineCache';
import type { MatchDetail, UpcomingMatchSummary } from '@/types/cricket';

const SELECTED_MATCH_KEY = 'livecricket_selected_match_v1';

export type MatchCatalogEntry = MatchDetail | UpcomingMatchSummary;

interface MatchContextValue {
  selectedMatchId: string;
  liveMatches: MatchDetail[];
  upcomingMatches: UpcomingMatchSummary[];
  selectedFixture: MatchCatalogEntry | null;
  loadingCatalog: boolean;
  selectMatch: (matchId: string) => void;
  refreshMatches: () => Promise<void>;
  updateLiveMatchSummary: (updated: MatchDetail) => void;
}

const MatchContext = createContext<MatchContextValue | null>(null);

export function MatchProvider({ children }: { children: React.ReactNode }) {
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [liveMatches, setLiveMatches] = useState<MatchDetail[]>([]);
  const [upcomingMatches, setUpcomingMatches] = useState<UpcomingMatchSummary[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('match');
    const fromStorage = window.localStorage.getItem(SELECTED_MATCH_KEY);
    const initial = fromQuery || fromStorage;
    if (initial) {
      setSelectedMatchId(initial);
    }

    const cached = loadOfflineCatalog();
    if (cached) {
      if (cached.matches.length > 0) setLiveMatches(cached.matches);
      if (cached.upcomingMatches.length > 0) setUpcomingMatches(cached.upcomingMatches);
    }
  }, []);

  const refreshMatches = useCallback(async () => {
    try {
      const catalog = await apiClient.listMatches();
      setLiveMatches(catalog.matches);
      setUpcomingMatches(catalog.upcomingMatches);
      saveOfflineCatalog({
        defaultMatchId: catalog.defaultMatchId,
        matches: catalog.matches,
        upcomingMatches: catalog.upcomingMatches,
      });

      setSelectedMatchId((current) => {
        const allIds = new Set([
          ...catalog.matches.map((m) => m.id),
          ...catalog.upcomingMatches.map((m) => m.id),
        ]);
        if (allIds.has(current)) return current;
        return catalog.defaultMatchId || catalog.matches[0]?.id || 'demo';
      });
    } catch {
      const cached = loadOfflineCatalog();
      if (cached) {
        if (cached.matches.length > 0) setLiveMatches(cached.matches);
        if (cached.upcomingMatches.length > 0) setUpcomingMatches(cached.upcomingMatches);
      }
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void refreshMatches();
  }, [refreshMatches]);

  const selectMatch = useCallback((matchId: string) => {
    setSelectedMatchId(matchId);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SELECTED_MATCH_KEY, matchId);
      } catch {
        // Ignore storage restrictions.
      }
    }
  }, []);

  const updateLiveMatchSummary = useCallback((updated: MatchDetail) => {
    setLiveMatches((prev) => {
      if (prev.length === 0) return [updated];
      const idx = prev.findIndex((m) => m.id === updated.id);
      if (idx === -1) return [...prev, updated];
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...updated };
      return copy;
    });
  }, []);

  const selectedFixture = useMemo<MatchCatalogEntry | null>(() => {
    return (
      liveMatches.find((m) => m.id === selectedMatchId) ??
      upcomingMatches.find((m) => m.id === selectedMatchId) ??
      liveMatches[0] ??
      null
    );
  }, [liveMatches, upcomingMatches, selectedMatchId]);

  const value = useMemo<MatchContextValue>(
    () => ({
      selectedMatchId,
      liveMatches,
      upcomingMatches,
      selectedFixture,
      loadingCatalog,
      selectMatch,
      refreshMatches,
      updateLiveMatchSummary,
    }),
    [
      selectedMatchId,
      liveMatches,
      upcomingMatches,
      selectedFixture,
      loadingCatalog,
      selectMatch,
      refreshMatches,
      updateLiveMatchSummary,
    ],
  );

  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}

export function useMatch(): MatchContextValue {
  const ctx = useContext(MatchContext);
  if (!ctx) {
    throw new Error('useMatch must be used inside MatchProvider');
  }
  return ctx;
}
