'use client';

import React from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '@/types/cricket';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  loading: boolean;
  errorMsg?: string | null;
  onRetry?: () => void;
}

export function LeaderboardPanel({
  entries,
  loading,
  errorMsg,
  onRetry,
}: LeaderboardPanelProps) {
  return (
    <section className="card" aria-labelledby="leaderboard-heading">
      <div className="card-header">
        <h2 id="leaderboard-heading" className="card-title">
          <Trophy size={16} aria-hidden="true" color="#f59e0b" />
          <span>Live Fan Leaderboard</span>
        </h2>
        <span className="badge">{entries.length} fans</span>
      </div>

      {loading && entries.length === 0 ? (
        <ul className="scroll-list skeleton" aria-busy="true" inert aria-hidden="true">
          <li>Rank #1 · Fan Predictor · 30 pts</li>
          <li>Rank #2 · Fan Predictor · 20 pts</li>
          <li>Rank #3 · Fan Predictor · 10 pts</li>
        </ul>
      ) : errorMsg ? (
        <div className="status-banner status-banner-error" role="alert">
          <span>{errorMsg}</span>
          {onRetry && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          No scored predictions yet. Pick an over bucket to enter the standings!
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="leaderboard-caption"
          className="table-wrapper"
        >
          <table className="data-table">
            <caption id="leaderboard-caption" className="visually-hidden">
              Prediction leaderboard standings
            </caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Fan</th>
                <th scope="col">Exact</th>
                <th scope="col">Pts</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.userId}>
                  <th scope="row">#{entry.rank}</th>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span className="avatar-circle" aria-hidden="true">
                        {entry.userName.slice(0, 1).toUpperCase()}
                      </span>
                      <span>{entry.userName}</span>
                    </span>
                  </td>
                  <td>{entry.correctPredictions}</td>
                  <td style={{ color: 'var(--text-warn)', fontWeight: 800 }}>
                    {entry.totalPoints} pts
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
