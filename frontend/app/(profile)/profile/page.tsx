'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Flame, Heart, Lock, RefreshCw, Target, Trophy, User, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiClient } from '@/services/apiClient';
import type { UserProfileResponse } from '@/types/cricket';

function renderBadgeIcon(icon: string) {
  switch (icon) {
    case 'trophy':
      return <Trophy size={18} aria-hidden="true" color="#d97706" />;
    case 'flame':
      return <Flame size={18} aria-hidden="true" color="#dc2626" />;
    case 'target':
      return <Target size={18} aria-hidden="true" color="#059669" />;
    case 'bolt':
      return <Zap size={18} aria-hidden="true" color="#7c3aed" />;
    default:
      return <Award size={18} aria-hidden="true" color="#1d4ed8" />;
  }
}

export default function ProfilePage() {
  const { token, user } = useAuth();
  const [data, setData] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingTeam, setSavingTeam] = useState<boolean>(false);
  const [favoriteTeam, setFavoriteTeam] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.getMyProfile(token);
      setData(res);
      setFavoriteTeam(res.profile.favoriteTeam ?? '');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to load fan profile.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleSaveFavoriteTeam = async (nextTeam: string) => {
    if (!token) return;
    setFavoriteTeam(nextTeam);
    setSavingTeam(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const updated = await apiClient.updateMyProfile(
        { favoriteTeam: nextTeam || null },
        token,
      );
      setData(updated);
      setStatusMsg(
        nextTeam ? `Favorite team updated to ${nextTeam}.` : 'Favorite team cleared.',
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Could not update favorite team.');
    } finally {
      setSavingTeam(false);
    }
  };

  if (!token) {
    return (
      <section className="card" aria-labelledby="profile-signin-heading">
        <h1 id="profile-signin-heading" style={{ marginTop: 0 }}>
          Fan Profile &amp; Achievements
        </h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Sign in to track your Prediction Accuracy, Total Points, Matches Watched, Favorite Team,
          and unlocked Badges.
        </p>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Link href="/login" className="btn">
            Sign in
          </Link>
          <Link href="/signup" className="btn btn-secondary">
            Create Fan Account
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="analytics-top-bar">
        <div>
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <User size={22} aria-hidden="true" color="#059669" />
            <span>{data?.profile.name ?? user?.name ?? 'Fan Profile'}</span>
          </h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {data?.profile.email ?? user?.email} · Role: {data?.profile.role ?? user?.role ?? 'fan'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadProfile()}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Refresh Profile</span>
        </button>
      </div>

      {statusMsg && (
        <div className="status-banner" role="status" style={{ borderColor: '#10b981', background: '#ecfdf5' }}>
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="status-banner status-banner-error" role="alert">
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="analytics-kpi-grid skeleton" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card">
              <h2>Loading</h2>
              <p>...</p>
            </div>
          ))}
        </div>
      ) : data ? (
        <>
          {/* #19 User Profile Metrics */}
          <section className="analytics-kpi-grid" aria-label="User Profile Statistics">
            <article className="card analytics-kpi-card">
              <span className="analytics-kpi-label">Prediction Accuracy</span>
              <div className="analytics-kpi-value" style={{ color: '#047857' }}>
                {data.profile.predictionAccuracy}%
              </div>
              <span className="field-hint">
                {data.profile.correctPredictions} / {data.profile.scoredPredictions} scored calls
              </span>
            </article>

            <article className="card analytics-kpi-card">
              <span className="analytics-kpi-label">Total Points</span>
              <div className="analytics-kpi-value" style={{ color: '#1d4ed8' }}>
                {data.profile.totalPoints}
              </div>
              <span className="field-hint">
                Current win streak: <strong>{data.profile.currentStreak}</strong>
              </span>
            </article>

            <article className="card analytics-kpi-card">
              <span className="analytics-kpi-label">Matches Watched</span>
              <div className="analytics-kpi-value">{data.profile.matchesWatched}</div>
              <span className="field-hint">
                {data.profile.chatMessagesCount} chat messages posted
              </span>
            </article>

            <article className="card analytics-kpi-card">
              <label htmlFor="favorite-team-select" className="analytics-kpi-label">
                <Heart size={14} aria-hidden="true" color="#dc2626" />
                <span>Favorite Team</span>
              </label>
              <select
                id="favorite-team-select"
                className="field-input"
                value={favoriteTeam}
                disabled={savingTeam}
                onChange={(e) => void handleSaveFavoriteTeam(e.target.value)}
                style={{ marginTop: '0.35rem' }}
              >
                <option value="">Select favorite team...</option>
                {data.availableTeams.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                {data.profile.favoriteTeam
                  ? `Supporting ${data.profile.favoriteTeam}`
                  : 'Pick a squad badge'}
              </span>
            </article>
          </section>

          {/* #15 Achievement System */}
          <section className="card" aria-labelledby="achievements-heading">
            <div className="card-header">
              <h2 id="achievements-heading" className="card-title">
                <Award size={17} aria-hidden="true" color="#d97706" />
                <span>Achievement System</span>
              </h2>
              <span className="badge badge-live">
                {data.achievements.filter((a) => a.unlocked).length} / {data.achievements.length}{' '}
                Unlocked
              </span>
            </div>

            <div className="achievement-grid">
              {data.achievements.map((badge) => (
                <article
                  key={badge.id}
                  className={
                    badge.unlocked
                      ? 'achievement-card achievement-unlocked'
                      : 'achievement-card achievement-locked'
                  }
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      {renderBadgeIcon(badge.icon)}
                      <strong>{badge.title}</strong>
                    </span>
                    {badge.unlocked ? (
                      <span className="badge badge-live">Unlocked</span>
                    ) : (
                      <span className="badge">
                        <Lock size={11} aria-hidden="true" /> {badge.progress}/{badge.target}
                      </span>
                    )}
                  </div>
                  <p className="field-hint" style={{ margin: '0.35rem 0 0.5rem' }}>
                    {badge.description}
                  </p>
                  <progress
                    className="bucket-meter"
                    max={badge.target}
                    value={badge.progress}
                    aria-label={`${badge.title} progress ${badge.progress} of ${badge.target}`}
                  />
                </article>
              ))}
            </div>
          </section>

          {/* Recent Predictions Ledger */}
          <section className="card" aria-labelledby="profile-preds-heading">
            <div className="card-header">
              <h2 id="profile-preds-heading" className="card-title">
                Recent Prediction History
              </h2>
              <Link href="/predictions" className="btn btn-secondary">
                Predict Next Over
              </Link>
            </div>
            {data.recentPredictions.length === 0 ? (
              <div className="empty-state">
                No over predictions submitted yet. Head to Live Match to lock in your first over!
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Match</th>
                      <th scope="col">Innings · Over</th>
                      <th scope="col">Pick</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentPredictions.map((p) => (
                      <tr key={p.id}>
                        <th scope="row">{p.matchId}</th>
                        <td>
                          Inn {p.innings} · Ov {p.overNumber}
                        </td>
                        <td>{p.bucket}</td>
                        <td>
                          <span
                            className={
                              p.status === 'SCORED'
                                ? p.points > 0
                                  ? 'badge badge-live'
                                  : 'badge badge-danger'
                                : 'badge badge-warn'
                            }
                          >
                            {p.status === 'SCORED' ? (p.points > 0 ? '✓ Hit' : '✗ Miss') : p.status}
                          </span>
                        </td>
                        <td>+{p.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
