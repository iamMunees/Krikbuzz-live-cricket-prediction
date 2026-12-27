'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { LeaderboardPanel } from '@/components/LeaderboardPanel';
import { MatchStrip } from '@/components/MatchStrip';
import { useMatch } from '@/contexts/MatchContext';
import { apiClient } from '@/services/apiClient';
import type { LeaderboardEntry } from '@/types/cricket';

export default function LeaderboardPage() {
  const { selectedMatchId, selectedFixture } = useMatch();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isUpcoming = selectedFixture?.status === 'UPCOMING';

  const loadLeaderboard = useCallback(async () => {
    if (isUpcoming) {
      setEntries([]);
      setLoading(false);
      setErrorMsg(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.getLeaderboard(selectedMatchId);
      setEntries(res);
    } catch {
      setErrorMsg('Unable to fetch live leaderboard right now.');
    } finally {
      setLoading(false);
    }
  }, [selectedMatchId, isUpcoming]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  return (
    <>
      <h1 style={{ margin: 0 }}>Standings</h1>
      <MatchStrip />
      {isUpcoming ? (
        <div className="empty-state">
          Standings begin once {selectedFixture?.shortTitle ?? 'this match'} goes live.
        </div>
      ) : (
        <LeaderboardPanel
          entries={entries}
          loading={loading}
          errorMsg={errorMsg}
          onRetry={() => void loadLeaderboard()}
        />
      )}
    </>
  );
}
