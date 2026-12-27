'use client';

import { ModeratorDashboardPanel } from '@/components/ModeratorDashboardPanel';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MatchStrip } from '@/components/MatchStrip';
import { useAuth } from '@/contexts/AuthContext';
import { useMatch } from '@/contexts/MatchContext';
import { ApiError, apiClient } from '@/services/apiClient';

export default function AdminPage() {
  const { user, token } = useAuth();
  const { selectedMatchId } = useMatch();
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    if (!token || user?.role !== 'admin') return;
    setLoadingMetrics(true);
    setMetricsError(null);
    try {
      const data = await apiClient.adminMetrics(token);
      setMetrics(data);
    } catch (err) {
      setMetricsError(err instanceof ApiError ? err.message : 'Unable to fetch runtime metrics.');
    } finally {
      setLoadingMetrics(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const triggerAction = async (
    action: 'step' | 'pause' | 'resume' | 'reset',
    outcome?: 0 | 1 | 2 | 3 | 4 | 6 | 'W',
  ) => {
    if (!token) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.adminSimulate({ matchId: selectedMatchId, action, outcome }, token);
      setStatusMsg(`Executed ${action}: ${JSON.stringify(res)}`);
      await loadMetrics();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Admin action failed');
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <section className="card" aria-labelledby="admin-heading">
        <h1 id="admin-heading">Admin Control Console</h1>
        <p role="alert">Administrator privileges are required to access this page.</p>
      </section>
    );
  }

  return (
    <>
      <h1 style={{ margin: 0 }}>Admin Control Console</h1>
      <MatchStrip />
      <section className="card" aria-labelledby="sim-controls-heading">
        <h2 id="sim-controls-heading" className="card-title" style={{ marginBottom: '0.85rem' }}>
          Simulator Controls
        </h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
          <button type="button" className="btn" onClick={() => void triggerAction('step')}>
            Step 1 Ball
          </button>
          <button type="button" className="btn" onClick={() => void triggerAction('step', 4)}>
            Force 4 Runs
          </button>
          <button type="button" className="btn" onClick={() => void triggerAction('step', 'W')}>
            Force Wicket
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void triggerAction('pause')}
          >
            Pause Loop
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void triggerAction('resume')}
          >
            Resume Loop
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void triggerAction('reset')}
          >
            Reset Demo Match
          </button>
        </div>

        {statusMsg && (
          <p role="status" style={{ color: 'var(--text-success)', marginTop: '0.75rem' }}>
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className="error-text" style={{ marginTop: '0.75rem' }}>
            {errorMsg}
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="metrics-heading">
        <div className="card-header">
          <h2 id="metrics-heading" className="card-title">
            Runtime Telemetry
          </h2>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadMetrics()}
            disabled={loadingMetrics}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {loadingMetrics && !metrics ? (
          <div role="status">
            <progress aria-label="Loading runtime metrics" />
            <p>Loading metrics...</p>
          </div>
        ) : metricsError ? (
          <div className="status-banner status-banner-error" role="alert">
            <span>{metricsError}</span>
          </div>
        ) : metrics ? (
          <pre style={{ margin: 0, overflowX: 'auto' }}>{JSON.stringify(metrics, null, 2)}</pre>
        ) : (
          <div className="empty-state">No runtime metrics recorded yet.</div>
        )}
      </section>

      <ModeratorDashboardPanel />
    </>
  );
}
