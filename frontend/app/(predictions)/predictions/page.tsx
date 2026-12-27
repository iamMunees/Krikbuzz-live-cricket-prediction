'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MatchStrip } from '@/components/MatchStrip';
import { PredictionPanel } from '@/components/PredictionPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useMatch } from '@/contexts/MatchContext';
import { apiClient } from '@/services/apiClient';
import type { MatchDetail, PredictionDistribution, PredictionItem } from '@/types/cricket';

export default function PredictionsPage() {
  const { token, isHydrated } = useAuth();
  const { selectedMatchId } = useMatch();
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [distribution, setDistribution] = useState<PredictionDistribution | null>(null);
  const [history, setHistory] = useState<PredictionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const m = await apiClient.getMatch(selectedMatchId);
      setMatch(m);
      if (m.status === 'UPCOMING') {
        setDistribution(null);
        setHistory([]);
        return;
      }
      const dist = await apiClient.getPredictionDistribution(selectedMatchId);
      setDistribution(dist);
      if (token) {
        const list = await apiClient.getMyPredictions(selectedMatchId, token);
        setHistory(list);
      } else {
        setHistory([]);
      }
    } catch {
      setErrorMsg('Unable to load prediction window and history right now.');
    } finally {
      setLoading(false);
    }
  }, [token, selectedMatchId]);

  useEffect(() => {
    if (!isHydrated) return;
    void loadData();
  }, [isHydrated, loadData]);

  return (
    <>
      <h1 style={{ margin: 0 }}>Over Predictions</h1>
      <MatchStrip />

      {errorMsg && (
        <div className="status-banner status-banner-error" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="btn btn-secondary" onClick={() => void loadData()}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      <div className="dashboard-grid">
        <div className="span-5">
          <PredictionPanel
            match={match}
            distribution={distribution}
            token={token}
            onPredicted={() => void loadData()}
          />
        </div>

        <section className="card span-7" aria-labelledby="history-heading">
          <div className="card-header">
            <h2 id="history-heading" className="card-title">
              My Predictions ({match?.shortTitle ?? selectedMatchId} · Cycle #{match?.matchCycle ?? 1})
            </h2>
          </div>

          {loading ? (
            <div role="status">
              <progress aria-label="Loading prediction history" />
              <p>Loading...</p>
            </div>
          ) : match?.status === 'UPCOMING' ? (
            <div className="empty-state">
              This fixture hasn&apos;t started yet. Switch to a live match above to place predictions.
            </div>
          ) : !token ? (
            <div className="empty-state">Sign in to view your prediction history.</div>
          ) : history.length === 0 ? (
            <div className="empty-state">No predictions submitted yet in this match cycle.</div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="predictions-table-caption"
              className="table-wrapper"
            >
              <table className="data-table responsive-stacked-table">
                <caption id="predictions-table-caption" className="visually-hidden">
                  Your over predictions and awarded points
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Innings</th>
                    <th scope="col">Over</th>
                    <th scope="col">Pick</th>
                    <th scope="col">Status</th>
                    <th scope="col">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Innings">{p.innings}</td>
                      <td data-label="Over">{p.overNumber}</td>
                      <td data-label="Pick">{p.bucket}</td>
                      <td data-label="Status">{p.status}</td>
                      <td data-label="Points">{p.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
