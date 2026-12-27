'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  Flame,
  RefreshCw,
  Target,
  TrendingUp,
  Wifi,
} from 'lucide-react';
import { MatchStrip } from '@/components/MatchStrip';
import { MatchIntelligenceViews } from '@/components/MatchIntelligenceViews';
import { useMatch } from '@/contexts/MatchContext';
import { useLiveMatchSocket } from '@/hooks/useLiveMatchSocket';
import { apiClient } from '@/services/apiClient';
import { deriveLiveMatchIntelligence } from '@/services/matchInsightsClient';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '@/services/offlineCache';
import type {
  BallItem,
  MatchDetail,
  PredictionBucket,
  PredictionDistribution,
} from '@/types/cricket';

interface OverAggregate {
  over: number;
  runs: number;
  wickets: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
  balls: number;
}

const BUCKET_LABELS: Array<{ key: PredictionBucket; label: string; color: string }> = [
  { key: '0-5', label: '0–5 runs', color: '#3b82f6' },
  { key: '6-10', label: '6–10 runs', color: '#059669' },
  { key: '11+', label: '11+ runs', color: '#d97706' },
];

function aggregateOvers(balls: BallItem[], innings: number): OverAggregate[] {
  const byOver = new Map<number, OverAggregate>();
  const filtered = balls
    .filter((b) => (b.innings ?? 1) === innings)
    .sort((a, b) => a.seq - b.seq);

  for (const b of filtered) {
    const existing = byOver.get(b.over) ?? {
      over: b.over,
      runs: 0,
      wickets: 0,
      cumulativeRuns: b.scoreRuns,
      cumulativeWickets: b.scoreWickets,
      balls: 0,
    };
    existing.runs += b.runs;
    existing.wickets += b.wicket ? 1 : 0;
    existing.balls += 1;
    existing.cumulativeRuns = Math.max(existing.cumulativeRuns, b.scoreRuns);
    existing.cumulativeWickets = Math.max(existing.cumulativeWickets, b.scoreWickets);
    byOver.set(b.over, existing);
  }

  return Array.from(byOver.values()).sort((a, b) => a.over - b.over);
}

export function AnalyticsDashboard() {
  const { selectedMatchId, selectedFixture, updateLiveMatchSummary } = useMatch();

  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [balls, setBalls] = useState<BallItem[]>([]);
  const [distribution, setDistribution] = useState<PredictionDistribution | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedInningsTab, setSelectedInningsTab] = useState<number>(1);
  const [focusedOver, setFocusedOver] = useState<OverAggregate | null>(null);

  const wormTitleId = useId();
  const wormDescId = useId();
  const barTitleId = useId();
  const barDescId = useId();

  const isUpcoming = selectedFixture?.status === 'UPCOMING' || match?.status === 'UPCOMING';
  const initialSeq = balls.length > 0 ? balls[balls.length - 1].seq : 0;

  const loadAnalytics = useCallback(
    async (showSkeleton: boolean) => {
      const cached = loadOfflineSnapshot(selectedMatchId);
      if (cached?.match) {
        setMatch(cached.match);
        setBalls(cached.balls);
      } else if (showSkeleton) {
        setMatch(null);
        setBalls([]);
      }

      if (showSkeleton && !cached?.match) {
        setLoading(true);
      }
      setErrorMsg(null);

      try {
        const matchData = await apiClient.getMatch(selectedMatchId);
        setMatch(matchData);
        setSelectedInningsTab(matchData.innings);

        if (matchData.status === 'UPCOMING') {
          setBalls([]);
          setDistribution(null);
          return;
        }

        updateLiveMatchSummary(matchData);

        const [ballRes, distRes] = await Promise.allSettled([
          apiClient.getBalls(selectedMatchId, 260),
          apiClient.getPredictionDistribution(selectedMatchId),
        ]);

        if (ballRes.status === 'fulfilled') setBalls(ballRes.value);
        if (distRes.status === 'fulfilled') setDistribution(distRes.value);

        saveOfflineSnapshot(
          {
            match: matchData,
            balls: ballRes.status === 'fulfilled' ? ballRes.value : undefined,
          },
          selectedMatchId,
        );
      } catch {
        const fallback = loadOfflineSnapshot(selectedMatchId);
        if (fallback?.match) {
          setMatch(fallback.match);
          setBalls(fallback.balls);
        } else {
          setErrorMsg('Unable to load live analytics telemetry right now.');
        }
      } finally {
        setLoading(false);
      }
    },
    [selectedMatchId, updateLiveMatchSummary],
  );

  useEffect(() => {
    setFocusedOver(null);
    void loadAnalytics(true);
  }, [loadAnalytics]);

  const handleBall = useCallback(
    (ball: BallItem) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].slice(-260);
      });

      setMatch((prev) => {
        if (!prev) return prev;
        const isOverEnd = ball.ball >= 6;
        const nextOver = isOverEnd ? ball.over + 1 : ball.over;
        const nextBall = isOverEnd ? 0 : ball.ball;
        const updated: MatchDetail = {
          ...prev,
          innings: ball.innings ?? prev.innings,
          runs: ball.scoreRuns,
          wickets: ball.scoreWickets,
          overNumber: nextOver,
          ballNumber: nextBall,
          overs: `${nextOver}.${nextBall}`,
          updatedAt: ball.timestamp ?? new Date().toISOString(),
        };
        updateLiveMatchSummary(updated);
        return updated;
      });

      // Keep ML projections, batting/bowling tables, and match cycle synced on over completion or wicket.
      if (ball.ball >= 6 || ball.wicket || (ball.over === 0 && ball.ball === 1)) {
        void apiClient
          .getMatch(selectedMatchId)
          .then((fresh) => {
            setMatch(fresh);
            setSelectedInningsTab(fresh.innings);
            updateLiveMatchSummary(fresh);
          })
          .catch(() => undefined);
        void apiClient
          .getPredictionDistribution(selectedMatchId)
          .then((d) => setDistribution(d))
          .catch(() => undefined);
      }
    },
    [selectedMatchId, updateLiveMatchSummary],
  );

  const socket = useLiveMatchSocket(
    selectedMatchId,
    initialSeq,
    {
      onBall: handleBall,
      onCommentary: () => undefined,
      onChat: () => undefined,
      onLeaderboard: () => undefined,
      onInningsSummary: () => undefined,
      onPredictionDistribution: (dist) => setDistribution(dist),
      onResyncRequired: () => {
        void loadAnalytics(false);
      },
    },
    { enabled: !isUpcoming },
  );

  const cycleBalls = useMemo(() => {
    if (!match) return balls;
    return balls.filter((b) => b.matchCycle === undefined || b.matchCycle === match.matchCycle);
  }, [balls, match]);

  const innings1Overs = useMemo(() => aggregateOvers(cycleBalls, 1), [cycleBalls]);
  const innings2Overs = useMemo(() => aggregateOvers(cycleBalls, 2), [cycleBalls]);

  const activeTabOvers = selectedInningsTab === 2 && innings2Overs.length > 0 ? innings2Overs : innings1Overs;

  const outcomeStats = useMemo(() => {
    const scope = cycleBalls.filter((b) => (b.innings ?? 1) === (match?.innings ?? 1));
    const counts = { dots: 0, ones: 0, twosThrees: 0, fours: 0, sixes: 0, wickets: 0 };
    for (const b of scope) {
      if (b.wicket) counts.wickets += 1;
      else if (b.runs === 0) counts.dots += 1;
      else if (b.runs === 1) counts.ones += 1;
      else if (b.runs === 2 || b.runs === 3) counts.twosThrees += 1;
      else if (b.runs === 4) counts.fours += 1;
      else if (b.runs === 6) counts.sixes += 1;
    }
    const total = scope.length;
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    const segments = [
      { label: 'Dot Balls (0)', count: counts.dots, pct: pct(counts.dots), color: '#64748b' },
      { label: 'Singles (1)', count: counts.ones, pct: pct(counts.ones), color: '#3b82f6' },
      { label: '2s & 3s', count: counts.twosThrees, pct: pct(counts.twosThrees), color: '#0ea5e9' },
      { label: 'Fours (4)', count: counts.fours, pct: pct(counts.fours), color: '#059669' },
      { label: 'Sixes (6)', count: counts.sixes, pct: pct(counts.sixes), color: '#7c3aed' },
      { label: 'Wickets (W)', count: counts.wickets, pct: pct(counts.wickets), color: '#dc2626' },
    ];
    const boundaryRuns = counts.fours * 4 + counts.sixes * 6;
    const totalRuns = scope.reduce((s, b) => s + b.runs, 0);
    const boundaryRunShare = totalRuns > 0 ? Math.round((boundaryRuns / totalRuns) * 100) : 0;

    let cursor = 0;
    const gradientStops: string[] = [];
    for (const seg of segments) {
      if (seg.count === 0) continue;
      const slice = (seg.count / Math.max(1, total)) * 100;
      const next = cursor + slice;
      gradientStops.push(`${seg.color} ${cursor.toFixed(1)}% ${next.toFixed(1)}%`);
      cursor = next;
    }

    return {
      total,
      segments,
      boundaryRunShare,
      dotPct: pct(counts.dots),
      donutGradient:
        gradientStops.length > 0
          ? `conic-gradient(${gradientStops.join(', ')})`
          : 'conic-gradient(#e2e8f0 0% 100%)',
    };
  }, [cycleBalls, match?.innings]);

  const homeTeam = match?.homeTeam ?? { code: 'HOM', name: 'Home XI', accentColor: '#047857' };
  const awayTeam = match?.awayTeam ?? { code: 'AWY', name: 'Away XI', accentColor: '#1d4ed8' };
  const battingTeam = match?.innings === 2 ? awayTeam : homeTeam;
  const fieldingTeam = match?.innings === 2 ? homeTeam : awayTeam;

  const totalBallsBowled = match ? match.overNumber * 6 + match.ballNumber : 0;
  const crr = totalBallsBowled > 0 && match ? ((match.runs / totalBallsBowled) * 6).toFixed(2) : '0.00';
  const phaseLabel = !match
    ? '—'
    : match.overNumber < 6
      ? 'Powerplay (Ov 0–5)'
      : match.overNumber < 15
        ? 'Middle Overs (Ov 6–14)'
        : 'Death Overs (Ov 15–19)';

  const maxOversCount = Math.max(1, match?.maxOvers ?? 20);
  const maxWormY = Math.max(
    60,
    match?.mlInsights?.projectedTotal ?? 0,
    match?.innings1Runs ?? 0,
    innings1Overs.at(-1)?.cumulativeRuns ?? 0,
    innings2Overs.at(-1)?.cumulativeRuns ?? 0,
  );
  const maxBarRuns = Math.max(12, ...activeTabOvers.map((o) => o.runs));

  // SVG Coordinate helpers (600x240 viewBox)
  const W = 600;
  const H = 240;
  const PAD = { top: 20, right: 20, bottom: 30, left: 40 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const mapWormPoint = (overCompleted: number, runs: number) => ({
    x: PAD.left + (Math.min(maxOversCount, overCompleted) / maxOversCount) * plotW,
    y: PAD.top + plotH - (runs / (maxWormY * 1.08)) * plotH,
  });

  const buildWormPath = (overs: OverAggregate[]) => {
    if (overs.length === 0) return '';
    const start = mapWormPoint(0, 0);
    const pts = overs.map((o) => mapWormPoint(o.over + 1, o.cumulativeRuns));
    return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} ` +
      pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  };

  const projectedTargetY =
    match?.mlInsights?.projectedTotal !== undefined
      ? mapWormPoint(maxOversCount, match.mlInsights.projectedTotal).y
      : null;

  const topCrowdBucket = distribution
    ? BUCKET_LABELS.reduce((best, cur) =>
        (distribution.percentages[cur.key] ?? 0) > (distribution.percentages[best.key] ?? 0)
          ? cur
          : best,
      )
    : null;

  const topBatters = useMemo(
    () => [...(match?.battingStats ?? [])].sort((a, b) => b.runs - a.runs).slice(0, 6),
    [match?.battingStats],
  );
  const topBowlers = useMemo(
    () =>
      [...(match?.bowlingStats ?? [])]
        .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)
        .slice(0, 5),
    [match?.bowlingStats],
  );

  const maxBatterRuns = Math.max(20, ...topBatters.map((b) => b.runs));
  const maxBowlerEcon = Math.max(10, ...topBowlers.map((b) => b.economy));

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.65rem',
        }}
      >
        <div>
          <h1 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <BarChart3 size={24} aria-hidden="true" color="#047857" />
            <span>Match &amp; ML Analytics</span>
          </h1>
          <p className="field-hint" style={{ margin: '0.2rem 0 0' }}>
            {match?.title ?? selectedFixture?.title ?? 'Real-time match telemetry'}
            {match?.venue ? ` · ${match.venue}` : ''}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {match && (
            <span
              className={match.dataSource === 'OFFICIAL_FEED' ? 'badge badge-live' : 'badge badge-warn'}
            >
              <span>{match.dataSource === 'OFFICIAL_FEED' ? 'OFFICIAL FEED' : 'SIMULATED'}</span>
            </span>
          )}
          <span
            className={
              isUpcoming
                ? 'badge badge-warn'
                : socket.status === 'connected'
                  ? 'badge badge-live'
                  : 'badge badge-warn'
            }
          >
            <Wifi size={13} aria-hidden="true" />
            <span>
              {isUpcoming
                ? 'Pre-Match'
                : socket.status === 'connected'
                  ? 'Live Telemetry'
                  : 'Snapshot / Reconnecting'}
            </span>
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: '38px', padding: '0.35rem 0.7rem', fontSize: '0.82rem' }}
            onClick={() => void loadAnalytics(false)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <MatchStrip />

      {errorMsg && (
        <div className="status-banner status-banner-error" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="btn btn-secondary" onClick={() => void loadAnalytics(true)}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !match ? (
        <div className="analytics-kpi-grid skeleton" aria-busy="true" inert aria-hidden="true">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="card">
              <h2>Loading Analytics KPI</h2>
              <p>Metric placeholder</p>
            </div>
          ))}
        </div>
      ) : isUpcoming ? (
        <div className="empty-state">
          Live scoring curves, over-by-over Manhattan bars, and ML forecasts activate as soon as{' '}
          <strong>{match?.shortTitle ?? selectedFixture?.shortTitle}</strong> starts.
        </div>
      ) : match ? (
        <>
          {/* KPI Summary Cards */}
          <section className="analytics-kpi-grid" aria-label="Key match and ML analytics indicators">
            <article className="card analytics-kpi-card">
              <div className="analytics-kpi-label">
                <Activity size={14} aria-hidden="true" color="#047857" />
                <span>{battingTeam.code} Score &amp; Run Rate</span>
              </div>
              <div className="analytics-kpi-value">
                {match.runs}/{match.wickets}{' '}
                <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  ({match.overs} OV)
                </span>
              </div>
              <div className="field-hint">
                CRR <strong>{crr}</strong> · Innings {match.innings} · Cycle #{match.matchCycle}
              </div>
            </article>

            <article className="card analytics-kpi-card">
              <div className="analytics-kpi-label">
                <TrendingUp size={14} aria-hidden="true" color="#1d4ed8" />
                <span>ML Projected Final Score</span>
              </div>
              <div className="analytics-kpi-value" style={{ color: 'var(--text-info)' }}>
                {match.mlInsights?.projectedTotal ?? '—'}
                {match.mlInsights && (
                  <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-muted)', marginLeft: '0.4rem' }}>
                    ({match.mlInsights.projectedRange.low}–{match.mlInsights.projectedRange.high})
                  </span>
                )}
              </div>
              <div className="field-hint">
                {match.mlInsights
                  ? `${match.mlInsights.modelName} · ±${match.mlInsights.projectedScoreMae} MAE (${match.mlInsights.trainedOnMatches} matches)`
                  : 'Trained on IPL dataset'}
              </div>
            </article>

            <article className="card analytics-kpi-card">
              <div className="analytics-kpi-label">
                <Flame size={14} aria-hidden="true" color="#d97706" />
                <span>Momentum (Last 5 OV)</span>
              </div>
              <div className="analytics-kpi-value">
                {match.mlInsights
                  ? `${match.mlInsights.runsLast5}/${match.mlInsights.wicketsLast5}`
                  : '—'}
              </div>
              <div className="field-hint">{phaseLabel}</div>
            </article>

            <article className="card analytics-kpi-card">
              <div className="analytics-kpi-label">
                <Target size={14} aria-hidden="true" color="#7c3aed" />
                <span>Next-Over ML vs Crowd</span>
              </div>
              <div className="analytics-kpi-value" style={{ fontSize: '1.25rem' }}>
                {match.mlInsights?.recommendedBucket
                  ? `${match.mlInsights.recommendedBucket} runs (${match.mlInsights.bucketProbabilities[match.mlInsights.recommendedBucket]}%)`
                  : 'Innings Complete'}
              </div>
              <div className="field-hint">
                {distribution && distribution.total > 0 && topCrowdBucket
                  ? `Crowd top pick: ${topCrowdBucket.label} (${distribution.percentages[topCrowdBucket.key]}% · ${distribution.total} votes)`
                  : 'No community picks yet for next over'}
              </div>
            </article>
          </section>

          {/* Primary Charts Grid */}
          <div className="analytics-grid">
            {/* 1. Cumulative Score Worm + ML Projection */}
            <section className="card" aria-labelledby="worm-heading">
              <div className="card-header">
                <h2 id="worm-heading" className="card-title">
                  <TrendingUp size={16} aria-hidden="true" color="#047857" />
                  <span>Cumulative Score Worm &amp; ML Target</span>
                </h2>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span className="badge badge-live">{homeTeam.code} (Inn 1)</span>
                  {innings2Overs.length > 0 && (
                    <span className="badge" style={{ borderColor: '#3b82f6', color: '#1d4ed8' }}>
                      {awayTeam.code} (Inn 2)
                    </span>
                  )}
                </div>
              </div>

              {innings1Overs.length === 0 && innings2Overs.length === 0 ? (
                <div className="empty-state">
                  Waiting for deliveries in Cycle #{match.matchCycle} to plot the run progression worm.
                </div>
              ) : (
                <figure className="analytics-figure">
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="analytics-chart-svg"
                    role="img"
                    aria-labelledby={`${wormTitleId} ${wormDescId}`}
                  >
                    <title id={wormTitleId}>
                      Cumulative run progression across overs for {match.shortTitle ?? selectedMatchId}
                    </title>
                    <desc id={wormDescId}>
                      Line chart showing cumulative team runs per over with wicket markers and ML
                      projected total {match.mlInsights?.projectedTotal ?? ''}.
                    </desc>

                    {/* Y grid lines */}
                    {[0.25, 0.5, 0.75, 1].map((frac) => {
                      const val = Math.round(maxWormY * frac);
                      const y = mapWormPoint(0, val).y;
                      return (
                        <g key={frac}>
                          <line
                            x1={PAD.left}
                            y1={y}
                            x2={W - PAD.right}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeDasharray="4 4"
                          />
                          <text
                            x={PAD.left - 6}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="10"
                            fill="#475569"
                          >
                            {val}
                          </text>
                        </g>
                      );
                    })}

                    {/* X axis baseline */}
                    <line
                      x1={PAD.left}
                      y1={PAD.top + plotH}
                      x2={W - PAD.right}
                      y2={PAD.top + plotH}
                      stroke="#94a3b8"
                    />
                    {[0, 5, 10, 15, maxOversCount].map((ov) => {
                      const x = mapWormPoint(ov, 0).x;
                      return (
                        <text
                          key={ov}
                          x={x}
                          y={H - 8}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#475569"
                        >
                          Ov {ov}
                        </text>
                      );
                    })}

                    {/* ML Projected Total dashed guide */}
                    {projectedTargetY !== null && (
                      <g>
                        <line
                          x1={PAD.left}
                          y1={projectedTargetY}
                          x2={W - PAD.right}
                          y2={projectedTargetY}
                          stroke="#1d4ed8"
                          strokeWidth="1.5"
                          strokeDasharray="6 4"
                        />
                        <text
                          x={W - PAD.right - 2}
                          y={Math.max(14, projectedTargetY - 5)}
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="700"
                          fill="#1d4ed8"
                        >
                          ML Proj: {match.mlInsights?.projectedTotal}
                        </text>
                      </g>
                    )}

                    {/* Innings 1 worm */}
                    {innings1Overs.length > 0 && (
                      <>
                        <path
                          d={buildWormPath(innings1Overs)}
                          fill="none"
                          stroke="#059669"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {innings1Overs.map((o) => {
                          const pt = mapWormPoint(o.over + 1, o.cumulativeRuns);
                          return (
                            <circle
                              key={`i1-${o.over}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={o.wickets > 0 ? 5 : 3}
                              fill={o.wickets > 0 ? '#dc2626' : '#059669'}
                              stroke="#ffffff"
                              strokeWidth="1.5"
                            />
                          );
                        })}
                      </>
                    )}

                    {/* Innings 2 worm */}
                    {innings2Overs.length > 0 && (
                      <>
                        <path
                          d={buildWormPath(innings2Overs)}
                          fill="none"
                          stroke="#1d4ed8"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {innings2Overs.map((o) => {
                          const pt = mapWormPoint(o.over + 1, o.cumulativeRuns);
                          return (
                            <circle
                              key={`i2-${o.over}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={o.wickets > 0 ? 5 : 3}
                              fill={o.wickets > 0 ? '#dc2626' : '#1d4ed8'}
                              stroke="#ffffff"
                              strokeWidth="1.5"
                            />
                          );
                        })}
                      </>
                    )}
                  </svg>
                  <figcaption className="analytics-caption">
                    Red dots indicate overs with wickets fallen. Dashed line marks ML projected innings score.
                  </figcaption>
                </figure>
              )}
            </section>

            {/* 2. Manhattan Over-by-Over Runs Bar Chart */}
            <section className="card" aria-labelledby="manhattan-heading">
              <div className="card-header">
                <h2 id="manhattan-heading" className="card-title">
                  <BarChart3 size={16} aria-hidden="true" color="#1d4ed8" />
                  <span>Over-by-Over Runs (Manhattan)</span>
                </h2>
                {innings2Overs.length > 0 && (
                  <div className="players-filter-bar" style={{ marginBottom: 0 }}>
                    <button
                      type="button"
                      className={
                        selectedInningsTab === 1 ? 'players-filter-btn is-active' : 'players-filter-btn'
                      }
                      aria-pressed={selectedInningsTab === 1}
                      onClick={() => setSelectedInningsTab(1)}
                    >
                      Inn 1 ({homeTeam.code})
                    </button>
                    <button
                      type="button"
                      className={
                        selectedInningsTab === 2 ? 'players-filter-btn is-active' : 'players-filter-btn'
                      }
                      aria-pressed={selectedInningsTab === 2}
                      onClick={() => setSelectedInningsTab(2)}
                    >
                      Inn 2 ({awayTeam.code})
                    </button>
                  </div>
                )}
              </div>

              {activeTabOvers.length === 0 ? (
                <div className="empty-state">No overs bowled in this innings yet.</div>
              ) : (
                <figure className="analytics-figure">
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="analytics-chart-svg"
                    role="img"
                    aria-labelledby={`${barTitleId} ${barDescId}`}
                  >
                    <title id={barTitleId}>
                      Runs scored per over in Innings {selectedInningsTab}
                    </title>
                    <desc id={barDescId}>
                      Vertical bar chart showing runs conceded and wickets per over across{' '}
                      {activeTabOvers.length} overs.
                    </desc>

                    <line
                      x1={PAD.left}
                      y1={PAD.top + plotH}
                      x2={W - PAD.right}
                      y2={PAD.top + plotH}
                      stroke="#94a3b8"
                    />

                    {[0.5, 1].map((frac) => {
                      const val = Math.round(maxBarRuns * frac);
                      const y = PAD.top + plotH - (val / (maxBarRuns * 1.12)) * plotH;
                      return (
                        <g key={frac}>
                          <line
                            x1={PAD.left}
                            y1={y}
                            x2={W - PAD.right}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeDasharray="4 4"
                          />
                          <text
                            x={PAD.left - 6}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="10"
                            fill="#475569"
                          >
                            {val}
                          </text>
                        </g>
                      );
                    })}

                    {activeTabOvers.map((o) => {
                      const slotW = plotW / maxOversCount;
                      const barW = Math.max(8, slotW * 0.68);
                      const x = PAD.left + o.over * slotW + (slotW - barW) / 2;
                      const barH = Math.max(
                        3,
                        (o.runs / (maxBarRuns * 1.12)) * plotH,
                      );
                      const y = PAD.top + plotH - barH;
                      const fill =
                        o.wickets > 0
                          ? '#dc2626'
                          : o.runs >= 11
                            ? '#d97706'
                            : o.runs >= 6
                              ? '#059669'
                              : '#3b82f6';

                      return (
                        <g
                          key={o.over}
                          tabIndex={0}
                          onMouseEnter={() => setFocusedOver(o)}
                          onFocus={() => setFocusedOver(o)}
                          style={{ cursor: 'pointer' }}
                        >
                          <rect
                            x={x}
                            y={y}
                            width={barW}
                            height={barH}
                            rx="3"
                            fill={fill}
                          />
                          <text
                            x={x + barW / 2}
                            y={Math.max(12, y - 4)}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight="700"
                            fill="#0f172a"
                          >
                            {o.runs}
                            {o.wickets > 0 ? `(${o.wickets}W)` : ''}
                          </text>
                          <text
                            x={x + barW / 2}
                            y={H - 8}
                            textAnchor="middle"
                            fontSize="9.5"
                            fill="#475569"
                          >
                            {o.over}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <figcaption className="analytics-caption">
                    {focusedOver
                      ? `Over ${focusedOver.over}: ${focusedOver.runs} runs, ${focusedOver.wickets} wicket(s) · Cumulative ${focusedOver.cumulativeRuns}/${focusedOver.cumulativeWickets}`
                      : 'Bar colors match prediction buckets: Blue (0–5), Green (6–10), Amber (11+), Red (Wicket fell).'}
                  </figcaption>
                </figure>
              )}

              {activeTabOvers.length > 0 && (
                <details className="analytics-data-disclosure">
                  <summary>View accessible over-by-over table</summary>
                  <div className="table-wrapper" style={{ maxBlockSize: '14rem', marginTop: '0.5rem' }}>
                    <table className="data-table">
                      <caption className="visually-hidden">
                        Innings {selectedInningsTab} over-by-over breakdown
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Over</th>
                          <th scope="col">Runs</th>
                          <th scope="col">Wickets</th>
                          <th scope="col">Cumulative</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTabOvers.map((o) => (
                          <tr key={o.over}>
                            <th scope="row">Over {o.over}</th>
                            <td>{o.runs}</td>
                            <td>{o.wickets}</td>
                            <td>
                              {o.cumulativeRuns}/{o.cumulativeWickets}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </section>

            {/* 3. Ball Outcome Breakdown Donut + Legend */}
            <section className="card" aria-labelledby="outcome-heading">
              <div className="card-header">
                <h2 id="outcome-heading" className="card-title">
                  <Activity size={16} aria-hidden="true" color="#7c3aed" />
                  <span>Delivery Outcome Breakdown</span>
                </h2>
                <span className="badge">{outcomeStats.total} balls</span>
              </div>

              {outcomeStats.total === 0 ? (
                <div className="empty-state">No deliveries recorded in this innings yet.</div>
              ) : (
                <div className="outcome-breakdown-layout">
                  <div
                    className="outcome-donut"
                    style={{ background: outcomeStats.donutGradient }}
                    aria-hidden="true"
                  >
                    <div className="outcome-donut-hole">
                      <strong>{outcomeStats.boundaryRunShare}%</strong>
                      <span>Boundary Runs</span>
                    </div>
                  </div>

                  <dl className="outcome-legend">
                    {outcomeStats.segments.map((seg) => (
                      <div key={seg.label} className="outcome-legend-row">
                        <dt>
                          <span
                            className="outcome-swatch"
                            style={{ background: seg.color }}
                            aria-hidden="true"
                          />
                          <span>{seg.label}</span>
                        </dt>
                        <dd>
                          <strong>{seg.count}</strong> ({seg.pct}%)
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              <p className="field-hint" style={{ margin: '0.65rem 0 0' }}>
                Dot ball rate: <strong>{outcomeStats.dotPct}%</strong> · Boundary run contribution:{' '}
                <strong>{outcomeStats.boundaryRunShare}%</strong>
              </p>
            </section>

            {/* 4. ML Classifier vs Community Vote Distribution */}
            <section className="card" aria-labelledby="ml-compare-heading">
              <div className="card-header">
                <h2 id="ml-compare-heading" className="card-title">
                  <Brain size={16} aria-hidden="true" color="#059669" />
                  <span>ML Model vs Community Picks</span>
                </h2>
                <span className="badge">
                  {match.mlInsights
                    ? `${Math.round(match.mlInsights.bucketModelAccuracy * 1000) / 10}% Test Acc`
                    : 'MLP'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {BUCKET_LABELS.map((b) => {
                  const mlPct = match.mlInsights?.bucketProbabilities[b.key] ?? 0;
                  const crowdPct = distribution?.percentages[b.key] ?? 0;
                  const crowdCount = distribution?.counts[b.key] ?? 0;
                  return (
                    <div key={b.key} className="ml-compare-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 700 }}>
                        <span>{b.label}</span>
                        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                          ML {mlPct}% · Crowd {crowdPct}% ({crowdCount})
                        </span>
                      </div>
                      <div className="comparison-bars">
                        <div className="comparison-bar-line">
                          <span className="comparison-tag">ML</span>
                          <progress
                            className="bucket-meter"
                            max={100}
                            value={mlPct}
                            aria-label={`ML probability for ${b.label}: ${mlPct}%`}
                            style={{ ['--meter-fill' as string]: b.color }}
                          />
                        </div>
                        <div className="comparison-bar-line">
                          <span className="comparison-tag">Fans</span>
                          <progress
                            className="bucket-meter"
                            max={100}
                            value={crowdPct}
                            aria-label={`Fan votes for ${b.label}: ${crowdPct}%`}
                            style={{ ['--meter-fill' as string]: '#0f172a' }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="field-hint" style={{ margin: '0.75rem 0 0' }}>
                {match.mlInsights?.trainingScope ??
                  `Trained on ${match.mlInsights?.trainedOnMatches ?? 617} IPL T20 matches (${match.mlInsights?.dataset ?? 'data.csv'}).`}{' '}
                {match.mlInsights?.calibrationNote ??
                  'Model probabilities reflect historical IPL patterns and are uncalibrated for other tournaments.'}
              </p>
            </section>
          </div>

          {/* Batting & Bowling Leaders Tables */}
          <div className="analytics-grid">
            <section className="card" aria-labelledby="top-batters-heading">
              <div className="card-header">
                <h2 id="top-batters-heading" className="card-title">
                  Batting Leaders ({battingTeam.code})
                </h2>
                <span className="badge">{topBatters.length} batters</span>
              </div>
              {topBatters.length === 0 ? (
                <div className="empty-state">No batting stats recorded in this innings yet.</div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Batting leaders table" className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Batter</th>
                        <th scope="col">R (B)</th>
                        <th scope="col">4s / 6s</th>
                        <th scope="col">SR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topBatters.map((b) => {
                        const barWidth = Math.round((b.runs / maxBatterRuns) * 100);
                        return (
                          <tr key={b.playerName}>
                            <th scope="row">
                              {b.playerName}
                              {b.isOut ? '' : '*'}
                            </th>
                            <td>
                              <strong>{b.runs}</strong> ({b.balls})
                              <div className="mini-stat-track" aria-hidden="true">
                                <div
                                  className="mini-stat-fill"
                                  style={{ width: `${barWidth}%`, background: '#059669' }}
                                />
                              </div>
                            </td>
                            <td>
                              {b.fours} / {b.sixes}
                            </td>
                            <td>{b.strikeRate}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="card" aria-labelledby="top-bowlers-heading">
              <div className="card-header">
                <h2 id="top-bowlers-heading" className="card-title">
                  Bowling Impact ({fieldingTeam.code})
                </h2>
                <span className="badge">{topBowlers.length} bowlers</span>
              </div>
              {topBowlers.length === 0 ? (
                <div className="empty-state">No bowling stats recorded in this innings yet.</div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Bowling leaders table" className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Bowler</th>
                        <th scope="col">O</th>
                        <th scope="col">R</th>
                        <th scope="col">W</th>
                        <th scope="col">Econ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topBowlers.map((b) => {
                        const econWidth = Math.min(100, Math.round((b.economy / maxBowlerEcon) * 100));
                        return (
                          <tr key={b.bowlerName}>
                            <th scope="row">{b.bowlerName}</th>
                            <td>{b.overs}</td>
                            <td>{b.runsConceded}</td>
                            <td>
                              <strong>{b.wickets}</strong>
                            </td>
                            <td>
                              {b.economy}
                              <div className="mini-stat-track" aria-hidden="true">
                                <div
                                  className="mini-stat-fill"
                                  style={{
                                    width: `${econWidth}%`,
                                    background: b.economy <= 7 ? '#059669' : b.economy <= 9.5 ? '#d97706' : '#dc2626',
                                  }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <MatchIntelligenceViews
            match={match}
            intelligence={match.intelligence ?? deriveLiveMatchIntelligence(match, cycleBalls)}
          />
        </>
      ) : null}
    </>
  );
}
