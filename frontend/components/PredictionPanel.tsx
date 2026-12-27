'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Lock, Sparkles, Target } from 'lucide-react';
import { ApiError, apiClient } from '@/services/apiClient';
import type {
  MatchDetail,
  PredictionBucket,
  PredictionDistribution,
  PredictionItem,
} from '@/types/cricket';

interface PredictionPanelProps {
  match: MatchDetail | null;
  distribution: PredictionDistribution | null;
  token: string | null;
  isOffline?: boolean;
  onPredicted?: () => void;
}

const BUCKET_META: Array<{ value: PredictionBucket; label: string; color: string }> = [
  { value: '0-5', label: '0-5 runs', color: '#3b82f6' },
  { value: '6-10', label: '6-10 runs', color: '#10b981' },
  { value: '11+', label: '11+ runs', color: '#f59e0b' },
];

export function PredictionPanel({
  match,
  distribution,
  token,
  isOffline = false,
  onPredicted,
}: PredictionPanelProps) {
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [myPredictions, setMyPredictions] = useState<PredictionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lastTickAtMs, setLastTickAtMs] = useState<number>(() => Date.now());

  const matchId = match?.id ?? null;
  const matchCycle = match?.matchCycle ?? 1;
  const matchInnings = match?.innings ?? 1;
  const matchOver = match?.overNumber ?? 0;
  const matchBall = match?.ballNumber ?? 0;
  const matchStatus = match?.status ?? 'UPCOMING';

  useEffect(() => {
    setLastTickAtMs(Date.now());
    setNowMs(Date.now());
  }, [matchId, matchCycle, matchInnings, matchOver, matchBall]);

  useEffect(() => {
    setStatusMessage(null);
    setErrorMessage(null);
  }, [matchId, matchCycle, matchInnings, matchOver]);

  const loadMyPredictions = useCallback(async () => {
    if (!token || !matchId || matchStatus === 'UPCOMING') {
      setMyPredictions([]);
      return;
    }
    try {
      const list = await apiClient.getMyPredictions(matchId, token);
      setMyPredictions(list);
    } catch {
      // Keep prior predictions on transient failures.
    }
  }, [token, matchId, matchStatus]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions, matchCycle, matchInnings, matchOver]);

  const nextOver =
    match && match.status === 'LIVE'
      ? match.ballNumber === 0
        ? match.overNumber
        : match.overNumber + 1
      : null;

  const windowOpen = Boolean(
    match &&
      match.status === 'LIVE' &&
      nextOver !== null &&
      nextOver < match.maxOvers,
  );

  useEffect(() => {
    if (!windowOpen || isOffline) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => clearInterval(timer);
  }, [windowOpen, isOffline]);

  const ballIntervalMs = Math.max(500, match?.ballIntervalMs ?? 3000);
  const ballsUntilLock = match
    ? match.ballNumber === 0
      ? 1
      : 6 - match.ballNumber + 1
    : 0;
  const totalWindowMs = 6 * ballIntervalMs;
  const elapsedSinceBallMs = Math.min(Math.max(0, nowMs - lastTickAtMs), ballIntervalMs);
  const remainingMs = windowOpen
    ? Math.max(0, ballsUntilLock * ballIntervalMs - elapsedSinceBallMs)
    : 0;
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const ringPct = windowOpen
    ? Math.max(4, Math.min(100, Math.round((remainingMs / totalWindowMs) * 100)))
    : 0;

  const ringColor =
    !windowOpen || isOffline
      ? '#94a3b8'
      : secondsLeft <= 3
        ? '#dc2626'
        : secondsLeft <= 6
          ? '#d97706'
          : '#059669';

  const activeSubmission =
    nextOver !== null
      ? myPredictions.find(
          (p) => p.innings === matchInnings && p.overNumber === nextOver,
        ) ?? null
      : null;

  const inPlaySubmission =
    match && match.ballNumber > 0
      ? myPredictions.find(
          (p) => p.innings === matchInnings && p.overNumber === match.overNumber,
        ) ?? null
      : null;

  const lastScoredSubmission =
    [...myPredictions].reverse().find((p) => p.status === 'SCORED') ?? null;

  useEffect(() => {
    if (activeSubmission) {
      setBucket(activeSubmission.bucket);
    }
  }, [activeSubmission]);

  const isLockedState =
    !match ||
    match.status !== 'LIVE' ||
    !windowOpen ||
    isOffline ||
    Boolean(activeSubmission);

  const lockBannerInfo = (() => {
    if (!match) return null;
    if (match.status === 'UPCOMING') {
      return {
        badge: 'PRE-MATCH',
        title: 'Predictions open at first ball',
        detail: 'Switch to a live fixture or wait for toss to lock in your first over pick.',
      };
    }
    if (isOffline) {
      return {
        badge: 'OFFLINE',
        title: 'Submissions paused offline',
        detail: 'Viewing community snapshot. Predictions re-enable automatically when online.',
      };
    }
    if (!windowOpen) {
      return {
        badge: 'CLOSED',
        title: `Innings ${match.innings} final over in play`,
        detail:
          match.innings === 1
            ? 'Next prediction window opens at the start of Innings 2.'
            : 'Match cycle finishing shortly; a fresh match will begin automatically.',
      };
    }
    if (activeSubmission) {
      return {
        badge: activeSubmission.status === 'LOCKED' ? 'LOCKED IN' : 'SUBMITTED',
        title: `Your Pick for Over ${nextOver}: ${activeSubmission.bucket} runs`,
        detail:
          activeSubmission.status === 'LOCKED'
            ? `Over ${nextOver}.1 is live — points award when Over ${nextOver} completes.`
            : `Prediction recorded. Automatically locks when ${nextOver}.1 is bowled.`,
      };
    }
    return null;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || nextOver === null || isLockedState) return;

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiClient.submitPrediction(
        { matchId: match!.id, overNumber: nextOver, bucket },
        token,
      );
      setMyPredictions((prev) => [
        ...prev.filter(
          (item) => !(item.innings === res.prediction.innings && item.overNumber === res.prediction.overNumber),
        ),
        res.prediction,
      ]);
      setStatusMessage(`Submitted for Over ${nextOver}: ${bucket} runs.`);
      onPredicted?.();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Could not submit prediction.');
    } finally {
      setSubmitting(false);
    }
  };

  const communityTotal = distribution?.total ?? 0;

  return (
    <section
      className={isLockedState ? 'card prediction-card-locked' : 'card'}
      aria-labelledby="prediction-heading"
    >
      <div className="card-header">
        <h2 id="prediction-heading" className="card-title">
          <Target size={16} aria-hidden="true" color="var(--text-info)" />
          <span>Predictions Hub {nextOver !== null ? `(Over ${nextOver})` : ''}</span>
        </h2>
        <span className="badge">{communityTotal} community picks</span>
      </div>

      {!match ? (
        <div className="empty-state">Waiting for match telemetry to open predictions.</div>
      ) : match.status === 'UPCOMING' ? (
        <div className="prediction-locked-banner" role="status">
          <div className="prediction-locked-head">
            <Lock size={15} aria-hidden="true" />
            <strong>Pre-Match Window</strong>
            <span className="badge">{lockBannerInfo?.badge}</span>
          </div>
          <p>{lockBannerInfo?.detail}</p>
        </div>
      ) : (
        <>
          {/* Countdown Ring + Current Lock Telemetry */}
          <div className="prediction-countdown-row">
            <div className="progress-ring-wrapper">
              <progress
                className="progress-ring"
                max={100}
                value={ringPct}
                aria-label="Prediction window countdown"
                aria-valuetext={
                  windowOpen && !isOffline
                    ? `Locks in ${secondsLeft} seconds (${ballsUntilLock} balls until Over ${nextOver}.1)`
                    : 'Prediction window locked'
                }
                style={{
                  ['--value' as string]: ringPct,
                  ['--fill-color' as string]: ringColor,
                }}
              />
              <div className="progress-ring-content" aria-hidden="true">
                {windowOpen && !isOffline ? (
                  <>
                    <strong style={{ fontSize: '0.92rem', lineHeight: 1 }}>{secondsLeft}s</strong>
                    <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
                      {ballsUntilLock}b
                    </span>
                  </>
                ) : (
                  <Lock size={15} aria-hidden="true" color="#475569" />
                )}
              </div>
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  {windowOpen
                    ? `Over ${nextOver} Window`
                    : `Innings ${match.innings} Ending`}
                </strong>
                <span
                  className={
                    !windowOpen || isOffline
                      ? 'badge badge-danger'
                      : activeSubmission
                        ? 'badge badge-live'
                        : secondsLeft <= 4
                          ? 'badge badge-warn'
                          : 'badge badge-live'
                  }
                >
                  {!windowOpen
                    ? 'CLOSED'
                    : isOffline
                      ? 'OFFLINE'
                      : activeSubmission
                        ? 'LOCKED IN'
                        : 'OPEN'}
                </span>
              </div>
              <p className="field-hint" style={{ margin: '0.2rem 0 0' }}>
                {windowOpen
                  ? `Locks at ${nextOver}.1 · 10 pts exact, 3 pts adjacent`
                  : 'Waiting for next innings prediction window.'}
              </p>
            </div>
          </div>

          {inPlaySubmission && (
            <div className="prediction-inplay-strip">
              <span>
                <Lock size={13} aria-hidden="true" style={{ verticalAlign: 'text-bottom', marginRight: '0.25rem' }} />
                In Play (Over {match.overNumber}): Your pick{' '}
                <strong>{inPlaySubmission.bucket} runs</strong>
              </span>
              <span className="badge badge-warn">LOCKED</span>
            </div>
          )}

          {lastScoredSubmission && !inPlaySubmission && (
            <div className="prediction-inplay-strip" style={{ borderColor: '#10b981', background: '#ecfdf5' }}>
              <span>
                Last Result (Over {lastScoredSubmission.overNumber}):{' '}
                <strong>{lastScoredSubmission.bucket} runs</strong>
              </span>
              <span className="badge badge-live">+{lastScoredSubmission.points} pts</span>
            </div>
          )}

          {lockBannerInfo && (
            <div
              className={
                activeSubmission
                  ? 'prediction-submitted-banner'
                  : 'prediction-locked-banner'
              }
              role="status"
            >
              <div className="prediction-locked-head">
                {activeSubmission ? (
                  <CheckCircle2 size={16} aria-hidden="true" color="#047857" />
                ) : (
                  <Lock size={15} aria-hidden="true" color="#b91c1c" />
                )}
                <strong>{lockBannerInfo.title}</strong>
                <span className={activeSubmission ? 'badge badge-live' : 'badge badge-danger'}>
                  {lockBannerInfo.badge}
                </span>
              </div>
              <p>{lockBannerInfo.detail}</p>
            </div>
          )}

          {match.mlInsights?.recommendedBucket && (
            <div
              className="status-banner"
              style={{
                marginBottom: '0.65rem',
                padding: '0.45rem 0.65rem',
                fontSize: '0.78rem',
                borderColor: '#10b981',
                background: '#ecfdf5',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Sparkles size={13} aria-hidden="true" color="#047857" />
                <span>
                  ML Advisor ({match.mlInsights.trainedOnMatches}m):{' '}
                  <strong style={{ color: 'var(--text-success)' }}>
                    {match.mlInsights.recommendedBucket} runs
                  </strong>{' '}
                  ({match.mlInsights.bucketProbabilities[match.mlInsights.recommendedBucket]}%)
                </span>
              </span>
              <span style={{ color: 'var(--text-muted)' }}>
                0-5: {match.mlInsights.bucketProbabilities['0-5']}% · 6-10:{' '}
                {match.mlInsights.bucketProbabilities['6-10']}% · 11+:{' '}
                {match.mlInsights.bucketProbabilities['11+']}%
              </span>
            </div>
          )}

          {myPredictions.length > 0 && (
            <div className="pred-history-strip" aria-label="Your Prediction History">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Your Predictions
                </span>
                <Link href="/predictions" style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-info)' }}>
                  Full History →
                </Link>
              </div>
              <div className="pred-history-chips">
                {myPredictions.slice(-8).map((item) => {
                  const isScored = item.status === 'SCORED';
                  const won = isScored && item.points > 0;
                  const mark = isScored ? (won ? '✓' : '✗') : '•';
                  const cls = isScored
                    ? won
                      ? 'pred-mark pred-mark-win'
                      : 'pred-mark pred-mark-miss'
                    : 'pred-mark pred-mark-open';
                  return (
                    <span
                      key={item.id}
                      className={cls}
                      title={`Over ${item.overNumber}: ${item.bucket} (${isScored ? `${item.points} pts` : item.status})`}
                    >
                      <strong>{mark}</strong> Ov {item.overNumber}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} aria-labelledby="prediction-heading">
            <fieldset
              disabled={isLockedState || submitting}
              style={{ border: 'none', padding: 0, margin: 0 }}
            >
              <legend className="field-hint" style={{ marginBottom: '0.5rem' }}>
                {activeSubmission
                  ? `Community distribution for Over ${nextOver} (${communityTotal} votes):`
                  : `Pick Over ${nextOver} runs · bars show community consensus (${communityTotal} votes):`}
              </legend>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {BUCKET_META.map((opt) => {
                  const pct = distribution?.percentages[opt.value] ?? 0;
                  const count = distribution?.counts[opt.value] ?? 0;
                  const isUserSubmitted = activeSubmission?.bucket === opt.value;
                  const selected = bucket === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={
                        isUserSubmitted
                          ? 'bucket-card bucket-card-submitted'
                          : selected
                            ? 'bucket-card bucket-card-selected'
                            : 'bucket-card'
                      }
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                          <input
                            type="radio"
                            name="bucket"
                            value={opt.value}
                            checked={selected}
                            onChange={() => setBucket(opt.value)}
                          />
                          <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{opt.label}</span>
                          {isUserSubmitted && (
                            <span className="badge badge-live" style={{ padding: '0.08rem 0.45rem', fontSize: '0.68rem' }}>
                              YOUR PICK
                            </span>
                          )}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          Community: {pct}% ({count})
                        </span>
                      </div>
                      <progress
                        className="bucket-meter"
                        max={100}
                        value={pct}
                        aria-label={`Community vote share for ${opt.label}: ${pct}%`}
                        style={{ ['--meter-fill' as string]: opt.color }}
                      />
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {errorMessage && (
              <p className="error-text" role="alert" style={{ margin: '0.6rem 0 0' }}>
                {errorMessage}
              </p>
            )}
            {statusMessage && (
              <p role="status" style={{ color: 'var(--text-success)', margin: '0.6rem 0 0', fontSize: '0.85rem' }}>
                {statusMessage}
              </p>
            )}

            <div style={{ marginTop: '0.75rem' }}>
              {!token ? (
                <Link href="/login" className="btn" style={{ width: '100%' }}>
                  Sign in to Predict
                </Link>
              ) : activeSubmission ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%' }}
                  disabled
                  aria-label="Prediction already submitted for this over"
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>Submitted · Over {nextOver} ({activeSubmission.bucket})</span>
                </button>
              ) : !windowOpen || isOffline ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%' }}
                  disabled
                  aria-label="Prediction window is locked"
                >
                  <Lock size={15} aria-hidden="true" />
                  <span>{isOffline ? 'Predictions Offline' : 'Prediction Window Locked'}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn"
                  style={{ width: '100%' }}
                  disabled={submitting}
                  aria-label={`Submit ${bucket} runs prediction for Over ${nextOver}`}
                >
                  {submitting ? 'Locking in...' : `Lock In ${bucket} Runs (Over ${nextOver})`}
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
