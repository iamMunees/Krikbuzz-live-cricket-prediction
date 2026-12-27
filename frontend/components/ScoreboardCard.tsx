'use client';

import React from 'react';
import { CalendarClock, Flame, MapPin, RefreshCw, Scale, TrendingUp, Trophy } from 'lucide-react';
import { deriveLiveMatchIntelligence } from '@/services/matchInsightsClient';
import { formatOfflineCachedTime } from '@/services/offlineCache';
import type { BallItem, MatchDetail, SocketConnectionState } from '@/types/cricket';

interface ScoreboardCardProps {
  match: MatchDetail | null;
  balls: BallItem[];
  loading: boolean;
  socketStatus: SocketConnectionState;
  cachedAt: string | null;
  recoveryLabel?: string | null;
  onRetry?: () => void;
}

function formatChipLabel(ball: BallItem): string {
  const extraTag =
    ball.extraType === 'WIDE'
      ? 'Wd'
      : ball.extraType === 'NO_BALL'
        ? 'Nb'
        : ball.extraType === 'BYE'
          ? 'B'
          : ball.extraType === 'LEG_BYE'
            ? 'Lb'
            : null;
  if (ball.wicket) {
    return ball.dismissalType === 'RUN_OUT' ? 'W(RO)' : 'W';
  }
  if (extraTag) {
    return ball.runs > 0 ? `${ball.runs}+${extraTag}` : extraTag;
  }
  if (ball.runs === 4) return '4';
  if (ball.runs === 6) return '6';
  return String(ball.runs);
}

function chipClassName(ball: BallItem): string {
  if (ball.wicket) return 'over-chip over-chip-wicket';
  if (ball.runs === 6) return 'over-chip over-chip-six';
  if (ball.runs === 4) return 'over-chip over-chip-boundary';
  return 'over-chip';
}

export function ScoreboardCard({
  match,
  balls,
  loading,
  socketStatus,
  cachedAt,
  recoveryLabel,
  onRetry,
}: ScoreboardCardProps) {
  if (loading && !match) {
    return (
      <>
        <p className="visually-hidden" role="status">
          Loading live match scorecard.
        </p>
        <section
          className="hero-scoreboard skeleton"
          aria-busy="true"
          inert
          aria-hidden="true"
        >
          <div className="hero-meta-bar">
            <span className="badge">Live T20 Match</span>
            <span className="badge">Syncing Scorecard</span>
          </div>
          <div className="hero-top-scores" style={{ marginTop: '0.65rem' }}>
            <span className="team-code">HOM</span>
            <span className="score-digits">128/3</span>
            <span className="team-code">AWY</span>
          </div>
          <p className="skeleton-subline" style={{ margin: '0.65rem auto 0', maxWidth: '22rem' }}>
            CRR 8.12 · Projected Total 164 · Last 5 Overs 44/1
          </p>
          <div className="over-strip" style={{ marginTop: '0.9rem' }}>
            <span className="over-chip">1</span>
            <span className="over-chip">4</span>
            <span className="over-chip">0</span>
            <span className="over-chip">6</span>
            <span className="over-chip">2</span>
            <span className="over-chip">W</span>
          </div>
        </section>
      </>
    );
  }

  if (!match) {
    return (
      <section className="hero-scoreboard" aria-labelledby="scoreboard-heading">
        <h2 id="scoreboard-heading" className="visually-hidden">
          Live Match Scoreboard
        </h2>
        <div style={{ textAlign: 'center', padding: '0.75rem 0.25rem' }}>
          <strong style={{ display: 'block', fontSize: '1.05rem' }}>
            Live Scoreboard Disconnected
          </strong>
          <p style={{ margin: '0.4rem 0 0.9rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            {recoveryLabel ?? 'Unable to reach the live match server and no cached snapshot is stored yet.'}
          </p>
          {onRetry && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>Retry Connection</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const homeTeam = match.homeTeam ?? { code: 'HOM', name: 'Home XI', accentColor: '#047857' };
  const awayTeam = match.awayTeam ?? { code: 'AWY', name: 'Away XI', accentColor: '#1d4ed8' };
  const battingTeam = match.innings === 2 ? awayTeam : homeTeam;
  const fieldingTeam = match.innings === 2 ? homeTeam : awayTeam;

  if (match.status === 'UPCOMING') {
    return (
      <section className="hero-scoreboard hero-scoreboard-upcoming" aria-labelledby="scoreboard-heading">
        <h2 id="scoreboard-heading" className="visually-hidden">
          {match.title ?? `${homeTeam.name} vs ${awayTeam.name}`} Upcoming Match Preview
        </h2>

        <div className="hero-meta-bar">
          <span className="badge" style={{ background: 'rgba(15,23,42,0.55)', color: '#e2e8f0', borderColor: 'rgba(255,255,255,0.22)' }}>
            <Trophy size={12} aria-hidden="true" />
            <span>{match.competition ?? 'T20 Match'}</span>
          </span>
          <span className="badge" style={{ background: 'rgba(245,158,11,0.22)', color: '#fde68a', borderColor: '#f59e0b' }}>
            <CalendarClock size={12} aria-hidden="true" />
            <span>{match.startTimeLabel ?? 'Upcoming Fixture'}</span>
          </span>
        </div>

        <div className="hero-top-scores" style={{ marginTop: '0.8rem' }}>
          <div className="hero-team-block">
            <span className="team-code">{homeTeam.code}</span>
            <span className="team-fullname">{homeTeam.name}</span>
          </div>
          <span className="hero-vs-pill">VS</span>
          <div className="hero-team-block">
            <span className="team-code">{awayTeam.code}</span>
            <span className="team-fullname">{awayTeam.name}</span>
          </div>
        </div>

        {match.venue && (
          <p style={{ textAlign: 'center', margin: '0.65rem 0 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            <MapPin size={13} aria-hidden="true" style={{ verticalAlign: 'text-bottom', marginRight: '0.3rem' }} />
            {match.venue} · {match.format ?? 'T20'} ({match.maxOvers} overs)
          </p>
        )}

        <div className="hero-players-grid" style={{ marginTop: '0.95rem' }}>
          <div className="hero-stat-box">
            <span className="hero-stat-label">Probable {homeTeam.code} Batting</span>
            <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {(match.battingLineup ?? []).slice(0, 5).join(' · ') || 'Lineups announced at toss'}
            </p>
          </div>
          <div className="hero-stat-box">
            <span className="hero-stat-label">Probable {awayTeam.code} Attack</span>
            <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {(match.bowlingAttack ?? []).slice(0, 5).join(' · ') || 'Lineups announced at toss'}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const totalBalls = match.overNumber * 6 + match.ballNumber;
  const crr = totalBalls > 0 ? ((match.runs / totalBalls) * 6).toFixed(2) : '0.00';

  const maxBalls = match.maxOvers * 6;
  const ballsRemaining = Math.max(0, maxBalls - totalBalls);
  const runsNeeded =
    match.innings === 2 ? Math.max(0, match.innings1Runs + 1 - match.runs) : null;
  const rrr =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded / ballsRemaining) * 6).toFixed(2)
      : null;

  const strikerStat = match.battingStats?.find((p) => p.playerName === match.currentBatsman);
  const nonStrikerStat = match.battingStats?.find((p) => p.playerName === match.nonStriker);
  const bowlerStat = match.bowlingStats?.find((b) => b.bowlerName === match.currentBowler);

  const currentInningsBalls = balls.filter(
    (b) => b.innings === undefined || b.innings === match.innings,
  );
  const currentOverBalls = currentInningsBalls
    .filter((b) => b.over === match.overNumber)
    .sort((a, b) => a.ball - b.ball);
  const prevOverNumber = match.overNumber > 0 ? match.overNumber - 1 : null;
  const prevOverBalls =
    prevOverNumber !== null
      ? currentInningsBalls
          .filter((b) => b.over === prevOverNumber)
          .sort((a, b) => a.ball - b.ball)
      : [];

  // Aggregate recent completed overs for the momentum timeline
  const completedOverMap = new Map<number, { runs: number; wickets: number }>();
  for (const b of currentInningsBalls) {
    if (b.over < match.overNumber) {
      const prev = completedOverMap.get(b.over) ?? { runs: 0, wickets: 0 };
      completedOverMap.set(b.over, {
        runs: prev.runs + b.runs + (b.extras ?? 0),
        wickets: prev.wickets + (b.wicket ? 1 : 0),
      });
    }
  }
  const recentOvers = Array.from(completedOverMap.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-5);

  const liveIntel = deriveLiveMatchIntelligence(match, balls);
  const momentum = liveIntel.momentum;
  const winningMomentum = liveIntel.winningMomentum;
  const winProb = liveIntel.winProbability;
  const strikerForm = liveIntel.playerForm.find((f) => f.playerName === match.currentBatsman);
  const nonStrikerForm = liveIntel.playerForm.find((f) => f.playerName === match.nonStriker);
  const currOvRuns = liveIntel.ballComparison.currentOverRuns;
  const prevOvRuns = liveIntel.ballComparison.previousOverRuns;
  const deltaOv = liveIntel.ballComparison.deltaRuns;

  return (
    <section className="hero-scoreboard" aria-labelledby="scoreboard-heading">
      <h2 id="scoreboard-heading" className="visually-hidden">
        {match.title ?? `${homeTeam.name} vs ${awayTeam.name}`} Live Scoreboard
      </h2>

      <div className="hero-meta-bar">
        <span className="hero-meta-title">
          <Trophy size={13} aria-hidden="true" />
          <span>{match.competition ?? 'T20 Series'}</span>
          {match.venue && <span className="hero-meta-venue">· {match.venue}</span>}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <span
            className="hero-meta-pill"
            title={
              match.dataSource === 'OFFICIAL_FEED'
                ? 'Ingested from external scored match feed'
                : 'Generated by built-in simulation engine (not an official broadcast score)'
            }
            style={
              match.dataSource === 'OFFICIAL_FEED'
                ? { background: 'rgba(16, 185, 129, 0.22)', color: '#a7f3d0', borderColor: 'rgba(16, 185, 129, 0.5)' }
                : { background: 'rgba(245, 158, 11, 0.22)', color: '#fde68a', borderColor: 'rgba(245, 158, 11, 0.5)' }
            }
          >
            {match.dataSource === 'OFFICIAL_FEED' ? 'OFFICIAL FEED' : 'SIMULATED'}
          </span>
          <span className="hero-meta-pill">
            {match.status === 'FINISHED'
              ? `Final · Cycle #${match.matchCycle}`
              : `Innings ${match.innings} · Cycle #${match.matchCycle}`}
          </span>
        </span>
      </div>

      <div className="hero-top-scores">
        <div className="hero-team-block">
          <span className="team-code">{battingTeam.code}</span>
          <span className="team-fullname">{battingTeam.name}</span>
        </div>

        <div className="hero-score-center">
          <span className="score-digits">
            {match.runs}/{match.wickets}
          </span>
          <span className="score-overs">
            ({match.overs} / {match.maxOvers} OV)
          </span>
        </div>

        <span className="hero-vs-pill" aria-hidden="true">
          VS
        </span>

        <div className="hero-team-block">
          <span className="team-code">{fieldingTeam.code}</span>
          <span className="team-secondary-score">
            {match.innings === 2
              ? `${match.innings1Runs}/${match.innings1Wickets} (${match.maxOvers}.0)`
              : 'Innings 2 Next'}
          </span>
        </div>
      </div>

      <div className="hero-metrics-strip">
        <span>
          CRR: <strong>{crr}</strong>
        </span>
        {rrr !== null && (
          <span>
            RRR: <strong>{rrr}</strong>
          </span>
        )}
        {runsNeeded !== null && (
          <span>
            Need <strong style={{ color: '#fde68a' }}>{runsNeeded}</strong> in{' '}
            <strong>{ballsRemaining}</strong>b
          </span>
        )}
        {match.mlInsights && (
          <span>
            Projected ({match.mlInsights.trainedOnMatches}m ML):{' '}
            <strong style={{ color: '#6ee7b7' }}>{match.mlInsights.projectedTotal}</strong> (
            {match.mlInsights.projectedRange.low}–{match.mlInsights.projectedRange.high}) · Last 5
            OV: <strong>{match.mlInsights.runsLast5}/{match.mlInsights.wicketsLast5}</strong>
          </span>
        )}
      </div>

      {/* #17 Live Win Probability Meter & #1 AI Match Momentum */}
      <div className="hero-intel-grid">
        <div className="hero-intel-box" aria-label="Live Win Probability">
          <div className="hero-intel-head">
            <span className="hero-intel-kicker hero-kicker-blue">
              <Scale size={13} aria-hidden="true" />
              <span>Win Probability</span>
            </span>
          </div>
          <div className="hero-momentum-row">
            <strong className="hero-prob-team" style={{ color: '#f8fafc' }}>
              {winProb.battingTeamCode} {winProb.battingTeamWinPct}%
            </strong>
            <span className="hero-prob-team" style={{ color: '#94a3b8' }}>
              {winProb.bowlingTeamCode} {winProb.bowlingTeamWinPct}%
            </span>
          </div>
          <div
            className="win-prob-bar"
            role="img"
            aria-label={`${winProb.battingTeamCode} ${winProb.battingTeamWinPct}% win chance vs ${winProb.bowlingTeamCode} ${winProb.bowlingTeamWinPct}%`}
          >
            <div
              className="win-prob-fill"
              style={{
                width: `${winProb.battingTeamWinPct}%`,
                background: battingTeam.accentColor || '#10b981',
              }}
            />
          </div>
          <p className="hero-intel-sub">{winProb.explanation}</p>
        </div>

        <div className="hero-intel-box" aria-label="Current Momentum and Winning Momentum">
          <div className="hero-intel-head">
            <span className="hero-intel-kicker hero-kicker-amber">
              <Flame size={13} aria-hidden="true" />
              <span>Momentum</span>
            </span>
            <span
              className={`hero-status-pill ${
                momentum.rating === 'Strong'
                  ? 'status-strong'
                  : momentum.rating === 'Under Pressure'
                    ? 'status-pressure'
                    : 'status-steady'
              }`}
            >
              {momentum.rating}
            </span>
          </div>
          <div className="hero-momentum-row">
            <span className="hero-momentum-lead">
              <TrendingUp size={13} aria-hidden="true" color="#34d399" />
              <strong>
                {winningMomentum.teamCode} {winningMomentum.probability}%
              </strong>
            </span>
            <span className="hero-momentum-score">{momentum.score}/100</span>
          </div>
          <p className="hero-intel-sub">
            {momentum.reasons[0]}
            {momentum.reasons[1] ? ` · ${momentum.reasons[1]}` : ''}
          </p>
        </div>
      </div>

      <div className="hero-players-grid">
        <div className="hero-stat-box">
          <div className="hero-stat-head">
            <span className="hero-stat-label">
              At the Crease · {battingTeam.code}
            </span>
            <span className="hero-stat-hint">Last 5</span>
          </div>

          <div className="hero-batter-item">
            <div className="hero-player-row">
              <strong className="hero-player-name">{match.currentBatsman}*</strong>
              <span className="hero-player-figures">
                {strikerStat ? (
                  <>
                    <strong className="hero-runs-num">{strikerStat.runs}</strong>{' '}
                    <span>({strikerStat.balls}b)</span>
                  </>
                ) : (
                  <span className="hero-role-tag">Strike</span>
                )}
              </span>
            </div>
            <div className="hero-batter-meta-row">
              {strikerForm && strikerForm.lastFiveBalls.length > 0 ? (
                <div
                  className="player-form-chips"
                  aria-label={`${match.currentBatsman} last 5 balls form`}
                >
                  {strikerForm.lastFiveBalls.map((b, i) => (
                    <span
                      key={`${b.seq}-${i}`}
                      className={`form-ball-chip form-ball-${strikerForm.formBlocks[i] ?? 'neutral'}`}
                    >
                      {b.label}
                    </span>
                  ))}
                </div>
              ) : (
                <span />
              )}
              {strikerStat && (
                <span className="hero-stat-hint">
                  {strikerStat.fours}×4 · {strikerStat.sixes}×6
                </span>
              )}
            </div>
          </div>

          <div className="hero-batter-item hero-batter-divider">
            <div className="hero-player-row hero-player-muted">
              <span className="hero-player-name">{match.nonStriker}</span>
              <span className="hero-player-figures">
                {nonStrikerStat ? (
                  <>
                    <strong className="hero-runs-num">{nonStrikerStat.runs}</strong>{' '}
                    <span>({nonStrikerStat.balls}b)</span>
                  </>
                ) : (
                  <span className="hero-role-tag">Non-striker</span>
                )}
              </span>
            </div>
            <div className="hero-batter-meta-row">
              {nonStrikerForm && nonStrikerForm.lastFiveBalls.length > 0 ? (
                <div
                  className="player-form-chips"
                  aria-label={`${match.nonStriker} last 5 balls form`}
                >
                  {nonStrikerForm.lastFiveBalls.map((b, i) => (
                    <span
                      key={`${b.seq}-${i}`}
                      className={`form-ball-chip form-ball-${nonStrikerForm.formBlocks[i] ?? 'neutral'}`}
                    >
                      {b.label}
                    </span>
                  ))}
                </div>
              ) : (
                <span />
              )}
              {nonStrikerStat && (
                <span className="hero-stat-hint">
                  {nonStrikerStat.fours}×4 · {nonStrikerStat.sixes}×6
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="hero-stat-box hero-stat-box-col">
          <div className="hero-batter-item">
            <div className="hero-stat-head">
              <span className="hero-stat-label">Bowling · {fieldingTeam.code}</span>
              <span className="hero-stat-hint">Spell</span>
            </div>
            <div className="hero-player-row">
              <strong className="hero-player-name">{match.currentBowler}</strong>
              <span className="hero-player-figures">
                {bowlerStat ? (
                  <strong className="hero-runs-num">
                    {bowlerStat.wickets}/{bowlerStat.runsConceded}
                  </strong>
                ) : (
                  <span className="hero-role-tag">Bowling</span>
                )}
              </span>
            </div>
            {bowlerStat && (
              <div className="hero-batter-meta-row">
                <span className="hero-stat-hint">{bowlerStat.overs} overs</span>
                <span className="hero-stat-hint">Econ {bowlerStat.economy}</span>
              </div>
            )}
          </div>

          <div className="hero-partnership-block hero-batter-divider">
            <div className="hero-stat-head" style={{ marginBottom: '0.2rem' }}>
              <span className="hero-stat-label">Partnership</span>
              <span className="hero-rr-pill">
                {match.partnershipBalls > 0
                  ? `${((match.partnershipRuns / match.partnershipBalls) * 6).toFixed(1)} RR`
                  : '0.0 RR'}
              </span>
            </div>
            <div className="hero-player-row">
              <span className="hero-partnership-value">
                <strong>{match.partnershipRuns}</strong>
                <span> runs ({match.partnershipBalls}b)</span>
              </span>
              <span className="hero-stat-hint">
                Target {liveIntel.partnership.milestoneNext}
              </span>
            </div>
            <div className="hero-partnership-track" aria-hidden="true">
              <div
                className="hero-partnership-fill"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((match.partnershipRuns / liveIntel.partnership.milestoneNext) * 100),
                  )}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="over-timeline" aria-label="Over timeline and ball comparison">
        <div className="over-strip">
          <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>
            Over {match.overNumber}:
          </span>
          {[1, 2, 3, 4, 5, 6].map((slot) => {
            const found = currentOverBalls.find((b) => b.ball === slot);
            const isNextSlot = !found && slot === match.ballNumber + 1;
            if (!found) {
              return (
                <span
                  key={slot}
                  className={isNextSlot ? 'over-chip over-chip-next' : 'over-chip over-chip-pending'}
                  aria-label={isNextSlot ? `Next ball ${match.overNumber}.${slot}` : `Ball ${match.overNumber}.${slot} pending`}
                >
                  {match.overNumber}.{slot}
                </span>
              );
            }
            return (
              <span key={slot} className={chipClassName(found)}>
                {match.overNumber}.{slot}: {formatChipLabel(found)}
              </span>
            );
          })}
          {prevOverNumber !== null && (
            <span className="over-comparison-pill">
              Ov {match.overNumber}: {currOvRuns}r vs Last: {prevOvRuns}r (
              {deltaOv >= 0 ? `+${deltaOv}` : deltaOv})
            </span>
          )}
        </div>

        {(prevOverBalls.length > 0 || recentOvers.length > 0) && (
          <div className="over-history-row">
            {prevOverBalls.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>
                  Prev (Ov {prevOverNumber}):
                </span>
                {prevOverBalls.map((b) => (
                  <span key={b.seq} className={chipClassName(b)}>
                    {formatChipLabel(b)}
                  </span>
                ))}
              </div>
            )}

            {recentOvers.length > 0 && (
              <div className="recent-overs-pills" aria-label="Recent completed overs summary">
                {recentOvers.map(([ov, stats]) => (
                  <span key={ov} className="recent-over-pill">
                    Ov {ov}: <strong>{stats.runs}</strong>
                    {stats.wickets > 0 ? `/${stats.wickets}w` : 'r'}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {cachedAt && socketStatus === 'offline' && (
        <p className="field-hint" style={{ margin: '0.55rem 0 0', color: '#fde68a' }}>
          Cached snapshot saved at {formatOfflineCachedTime(cachedAt)}.
        </p>
      )}
    </section>
  );
}
