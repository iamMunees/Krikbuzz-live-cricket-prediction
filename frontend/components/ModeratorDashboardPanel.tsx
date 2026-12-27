'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Flag, RefreshCw, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiClient } from '@/services/apiClient';
import type { ModerationDashboardData } from '@/types/cricket';

export function ModeratorDashboardPanel() {
  const { token, user } = useAuth();
  const [data, setData] = useState<ModerationDashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadModeration = useCallback(async () => {
    if (!token || user?.role !== 'admin') return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.getChatModeration(token);
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to load moderation dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    void loadModeration();
  }, [loadModeration]);

  const handleBanToggle = async (targetUserId: string, unban: boolean, name?: string) => {
    if (!token) return;
    setBusyUserId(targetUserId);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await apiClient.banChatUser(
        targetUserId,
        unban
          ? { unban: true, reason: 'Unbanned by moderator' }
          : { banMinutes: 1440, reason: 'Banned from Moderator Dashboard' },
        token,
      );
      setActionMsg(
        unban
          ? `Unbanned ${name ?? targetUserId} successfully.`
          : `Banned ${name ?? targetUserId} from fan chat for 24h.`,
      );
      await loadModeration();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Moderation action failed.');
    } finally {
      setBusyUserId(null);
    }
  };

  if (user?.role !== 'admin') return null;

  return (
    <section className="card" aria-labelledby="moderator-dashboard-heading">
      <div className="card-header">
        <h2 id="moderator-dashboard-heading" className="card-title">
          <ShieldAlert size={17} aria-hidden="true" color="#dc2626" />
          <span>Moderator Dashboard</span>
        </h2>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadModeration()}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {actionMsg && (
        <p role="status" style={{ color: 'var(--text-success)', margin: '0 0 0.75rem' }}>
          {actionMsg}
        </p>
      )}
      {errorMsg && (
        <div className="status-banner status-banner-error" role="alert" style={{ marginBottom: '0.75rem' }}>
          <span>{errorMsg}</span>
        </div>
      )}

      {data && (
        <>
          <div className="stats-ratio-grid" style={{ marginBottom: '1rem' }}>
            <article className="stats-mini-card">
              <span className="field-hint">Blocked Messages</span>
              <strong>{data.blockedMessages.length}</strong>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Spam Flagged Users</span>
              <strong>{data.spamUsers.length}</strong>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Reported Messages</span>
              <strong>{data.reportedMessages.length}</strong>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Banned / Muted Users</span>
              <strong>{data.bannedUsers.length}</strong>
            </article>
          </div>

          <div className="analytics-grid">
            {/* Blocked Messages */}
            <article className="report-box">
              <h3>
                <ShieldAlert size={14} aria-hidden="true" /> Blocked Messages
              </h3>
              {data.blockedMessages.length === 0 ? (
                <p className="field-hint">No blocked or rate-limited chat messages recorded.</p>
              ) : (
                <ul className="mod-list">
                  {data.blockedMessages.slice(0, 12).map((item) => (
                    <li key={item.id} className="mod-item">
                      <div>
                        <strong>{item.userName ?? item.userId.slice(0, 8)}</strong> ·{' '}
                        <span className="badge badge-danger">{item.eventType}</span>
                        <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem' }}>{item.message}</p>
                        <span className="field-hint">{item.reason}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ minHeight: '32px', padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                        disabled={busyUserId === item.userId}
                        onClick={() => void handleBanToggle(item.userId, false, item.userName ?? undefined)}
                      >
                        <Ban size={13} aria-hidden="true" />
                        <span>Ban User</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            {/* Spam Users & Reported Messages */}
            <article className="report-box">
              <h3>
                <Users size={14} aria-hidden="true" /> Spam Users &amp; Reports
              </h3>
              {data.spamUsers.length === 0 && data.reportedMessages.length === 0 ? (
                <p className="field-hint">No spam users or fan reports flagged.</p>
              ) : (
                <ul className="mod-list">
                  {data.spamUsers.map((sp) => (
                    <li key={sp.userId} className="mod-item">
                      <div>
                        <strong>{sp.userName}</strong>{' '}
                        <span className="badge badge-warn">{sp.incidents} incidents</span>
                        <span className="field-hint" style={{ display: 'block' }}>
                          {sp.lastReason}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ minHeight: '32px', padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                        disabled={busyUserId === sp.userId}
                        onClick={() => void handleBanToggle(sp.userId, false, sp.userName)}
                      >
                        <Ban size={13} aria-hidden="true" />
                        <span>Ban User</span>
                      </button>
                    </li>
                  ))}

                  {data.reportedMessages.map((rep) => (
                    <li key={rep.id} className="mod-item">
                      <div>
                        <strong>{rep.user}</strong> ·{' '}
                        <span className="badge badge-warn">
                          <Flag size={11} aria-hidden="true" /> {rep.reportedCount ?? 1} reports
                        </span>
                        <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem' }}>{rep.text}</p>
                      </div>
                      {rep.userId && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ minHeight: '32px', padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                          disabled={busyUserId === rep.userId}
                          onClick={() => void handleBanToggle(rep.userId!, false, rep.user)}
                        >
                          <Ban size={13} aria-hidden="true" />
                          <span>Ban User</span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>

          {/* Active Banned / Muted Users */}
          <div style={{ marginTop: '1rem' }}>
            <h3 style={{ fontSize: '0.92rem', margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <CheckCircle2 size={15} aria-hidden="true" color="#059669" />
              <span>Active Restricted Users ({data.bannedUsers.length})</span>
            </h3>
            {data.bannedUsers.length === 0 ? (
              <p className="field-hint">No users are currently banned or muted.</p>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">User</th>
                      <th scope="col">Email</th>
                      <th scope="col">Muted Until</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bannedUsers.map((u) => (
                      <tr key={u.id}>
                        <th scope="row">{u.name}</th>
                        <td>{u.email}</td>
                        <td>{u.mutedUntil ? new Date(u.mutedUntil).toLocaleString() : 'Active'}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: '32px', padding: '0.2rem 0.6rem', fontSize: '0.78rem' }}
                            disabled={busyUserId === u.id}
                            onClick={() => void handleBanToggle(u.id, true, u.name)}
                          >
                            <ShieldCheck size={14} aria-hidden="true" />
                            <span>Unban</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
