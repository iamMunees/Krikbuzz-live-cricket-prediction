'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Settings } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiClient } from '@/services/apiClient';

interface AdminScorerPanelProps {
  matchId?: string;
  isUpcoming?: boolean;
}

export function AdminScorerPanel({ matchId = 'demo', isUpcoming = false }: AdminScorerPanelProps) {
  const { user, token } = useAuth();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const runCommand = async (
    action: 'step' | 'pause' | 'resume' | 'reset',
    outcome?: 0 | 1 | 2 | 3 | 4 | 6 | 'W',
  ) => {
    if (!token || isUpcoming) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiClient.adminSimulate({ matchId, action, outcome }, token);
      setFeedback(`Triggered ${outcome !== undefined ? `${outcome}` : action} (${matchId})`);
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Admin command failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="admin-scorer-heading">
      <div className="card-header">
        <h2 id="admin-scorer-heading" className="card-title">
          <Settings size={16} aria-hidden="true" color="var(--text-muted)" />
          <span>Admin Scorer Panel</span>
        </h2>
        <span className="badge">{user?.role === 'admin' ? 'Unlocked' : 'Admin RBAC'}</span>
      </div>

      {!token || user?.role !== 'admin' ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 0.5rem' }}>
            Server-enforced admin access required (HTTP 403 for fans).
          </p>
          <Link href="/login" style={{ color: 'var(--text-info)' }}>
            Sign in with admin credentials
          </Link>
        </div>
      ) : isUpcoming ? (
        <div className="empty-state">Scorer controls become active when the fixture goes live.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.45rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCommand('step', 1)}
            >
              +1 Run
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCommand('step', 4)}
            >
              4
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCommand('step', 6)}
            >
              6
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCommand('step', 'W')}
            >
              W
            </button>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '0.45rem',
              marginTop: '0.45rem',
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCommand('step')}
            >
              +1 Ball
            </button>
            <button
              type="button"
              className="btn btn-primary-blue"
              disabled={busy}
              onClick={() => void runCommand('reset')}
            >
              Reset Match
            </button>
          </div>
          {feedback && (
            <p role="status" className="field-hint" style={{ margin: '0.5rem 0 0', color: 'var(--text-success)' }}>
              {feedback}
            </p>
          )}
        </>
      )}
    </section>
  );
}
