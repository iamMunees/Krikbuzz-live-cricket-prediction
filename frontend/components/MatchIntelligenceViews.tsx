'use client';

import React, { useState } from 'react';
import {
  Activity,
  Compass,
  FileText,
  Flame,
  Printer,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { MatchDetail, MatchIntelligence } from '@/types/cricket';

interface MatchIntelligenceViewsProps {
  match: MatchDetail;
  intelligence: MatchIntelligence;
}

export function MatchIntelligenceViews({ match, intelligence }: MatchIntelligenceViewsProps) {
  const [selectedSector, setSelectedSector] = useState<'Left' | 'Right' | 'Straight' | 'Behind' | null>(null);

  const stats = intelligence.matchStats;
  const wagon = intelligence.wagonWheel;
  const heat = intelligence.pitchHeatMap;
  const report = intelligence.matchReport;
  const wp = intelligence.winProbability;

  const sectorCoords: Record<'Left' | 'Right' | 'Straight' | 'Behind', { x: number; y: number }> = {
    Left: { x: 35, y: 120 },
    Right: { x: 205, y: 120 },
    Straight: { x: 120, y: 205 },
    Behind: { x: 120, y: 35 },
  };

  const maxHeatBalls = Math.max(1, ...heat.zones.map((z) => z.balls));
  const rrPts = stats.runRateByOver;
  const rrW = 480;
  const rrH = 165;
  const rrMax = Math.max(12, ...rrPts.map((p) => p.runRate), 10);

  return (
    <div className="intel-sections-stack">
      {/* #12 Match Statistics Dashboard & #17 Win Probability Summary */}
      <div className="analytics-grid">
        <section className="card" aria-labelledby="match-stats-heading">
          <div className="card-header">
            <h2 id="match-stats-heading" className="card-title">
              <Activity size={16} aria-hidden="true" color="#059669" />
              <span>Match Statistics</span>
            </h2>
            <span className="badge">CRR {stats.currentRunRate.toFixed(2)}</span>
          </div>

          <div className="stats-ratio-grid">
            <article className="stats-mini-card">
              <span className="field-hint">Dot %</span>
              <strong style={{ fontSize: '1.25rem' }}>{stats.dotPct}%</strong>
              <span className="field-hint">{stats.dotBalls} dot balls</span>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Boundary %</span>
              <strong style={{ fontSize: '1.25rem', color: '#047857' }}>{stats.boundaryPct}%</strong>
              <span className="field-hint">
                {stats.boundaries} hits ({stats.boundaryRuns}r)
              </span>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Singles / 2s %</span>
              <strong style={{ fontSize: '1.25rem', color: '#1d4ed8' }}>{stats.singlesPct}%</strong>
              <span className="field-hint">{stats.singlesAndTwos} deliveries</span>
            </article>
            <article className="stats-mini-card">
              <span className="field-hint">Strike Rotation %</span>
              <strong style={{ fontSize: '1.25rem', color: '#7c3aed' }}>
                {stats.strikeRotationPct}%
              </strong>
              <span className="field-hint">Non-dot rotation rate</span>
            </article>
          </div>

          <div style={{ marginTop: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
              <strong style={{ fontSize: '0.84rem' }}>Run Rate Graph (RPO by Over)</strong>
              <span className="field-hint">{rrPts.length} overs plotted</span>
            </div>
            {rrPts.length === 0 ? (
              <div className="empty-state" style={{ padding: '0.75rem' }}>
                Run Rate progression appears after the first over balls.
              </div>
            ) : (
              <svg viewBox={`0 0 ${rrW} ${rrH}`} className="analytics-chart-svg" role="img" aria-label="Run rate by over chart">
                {[0.25, 0.5, 0.75, 1].map((f) => {
                  const y = rrH - 22 - (rrH - 36) * f;
                  return (
                    <g key={f}>
                      <line x1={32} y1={y} x2={rrW - 14} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                      <text x={26} y={y + 3} fontSize="9" textAnchor="end" fill="#64748b">
                        {Math.round(rrMax * f)}
                      </text>
                    </g>
                  );
                })}
                <polyline
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                  points={rrPts
                    .map((p, idx) => {
                      const x =
                        rrPts.length === 1
                          ? 60
                          : 38 + (idx / Math.max(1, rrPts.length - 1)) * (rrW - 58);
                      const y = rrH - 22 - (p.runRate / rrMax) * (rrH - 36);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
                {rrPts.map((p, idx) => {
                  const x =
                    rrPts.length === 1
                      ? 60
                      : 38 + (idx / Math.max(1, rrPts.length - 1)) * (rrW - 58);
                  const y = rrH - 22 - (p.runRate / rrMax) * (rrH - 36);
                  return (
                    <g key={p.over}>
                      <circle cx={x} cy={y} r={3.5} fill={p.wickets > 0 ? '#dc2626' : '#059669'} />
                      <text x={x} y={rrH - 6} fontSize="9" textAnchor="middle" fill="#64748b">
                        Ov {p.over}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </section>

        {/* #1 & #17 Live Win Probability + Winning Momentum Breakdown */}
        <section className="card" aria-labelledby="win-prob-heading">
          <div className="card-header">
            <h2 id="win-prob-heading" className="card-title">
              <TrendingUp size={16} aria-hidden="true" color="#1d4ed8" />
              <span>Win Probability &amp; Momentum</span>
            </h2>
            <span className="badge badge-live">
              {intelligence.winningMomentum.teamCode} {intelligence.winningMomentum.probability}%
            </span>
          </div>

          <div className="win-prob-detail-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '0.9rem' }}>
              <span>
                {wp.battingTeamCode}: {wp.battingTeamWinPct}%
              </span>
              <span>
                {wp.bowlingTeamCode}: {wp.bowlingTeamWinPct}%
              </span>
            </div>
            <div className="win-prob-bar" style={{ height: '0.7rem', background: '#dbeafe' }}>
              <div
                className="win-prob-fill"
                style={{ width: `${wp.battingTeamWinPct}%`, background: '#059669' }}
              />
            </div>
            <p className="field-hint" style={{ margin: '0.45rem 0 0' }}>
              {wp.explanation}
            </p>
          </div>

          <div className="momentum-reasons-box" style={{ marginTop: '0.8rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.88rem' }}>
                <Flame size={15} aria-hidden="true" color="#d97706" />
                <span>
                  Current Momentum: {intelligence.momentum.battingTeamCode} ({intelligence.momentum.rating})
                </span>
              </strong>
              <span className="badge">{intelligence.momentum.score}/100</span>
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {intelligence.momentum.reasons.map((r, i) => (
                <li key={i} style={{ marginBottom: '0.2rem' }}>
                  {r}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* #5 Wagon Wheel + #10 Bowling Heat Map */}
      <div className="analytics-grid">
        <section className="card" aria-labelledby="wagon-heading">
          <div className="card-header">
            <h2 id="wagon-heading" className="card-title">
              <Compass size={16} aria-hidden="true" color="#059669" />
              <span>Wagon Wheel (Shot Sectors)</span>
            </h2>
            <span className="badge">{wagon.totalRuns} runs mapped</span>
          </div>

          <div className="wagon-layout">
            <svg viewBox="0 0 240 240" className="wagon-svg" role="img" aria-label="Wagon wheel shot distribution across Left, Right, Straight, and Behind">
              <circle cx="120" cy="120" r="105" fill="#ecfdf5" stroke="#10b981" strokeWidth="2" />
              <circle cx="120" cy="120" r="62" fill="none" stroke="#6ee7b7" strokeDasharray="4 4" />
              <rect x="111" y="92" width="18" height="56" rx="3" fill="#fde68a" stroke="#d97706" />
              <circle cx="120" cy="108" r="5" fill="#0f172a" />

              {wagon.sectors.map((sec) => {
                const pos = sectorCoords[sec.zone];
                const isSelected = selectedSector === sec.zone;
                const strokeColor =
                  sec.zone === 'Straight'
                    ? '#059669'
                    : sec.zone === 'Left'
                      ? '#1d4ed8'
                      : sec.zone === 'Right'
                        ? '#7c3aed'
                        : '#d97706';
                return (
                  <g
                    key={sec.zone}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedSector((prev) => (prev === sec.zone ? null : sec.zone))}
                  >
                    <line
                      x1="120"
                      y1="108"
                      x2={pos.x}
                      y2={pos.y}
                      stroke={strokeColor}
                      strokeWidth={isSelected ? 5 : Math.max(2, Math.round((sec.sharePct / 100) * 8))}
                      strokeOpacity={selectedSector && !isSelected ? 0.3 : 0.9}
                    />
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r="17"
                      fill={isSelected ? strokeColor : '#ffffff'}
                      stroke={strokeColor}
                      strokeWidth="2"
                    />
                    <text
                      x={pos.x}
                      y={pos.y - 2}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill={isSelected ? '#ffffff' : '#0f172a'}
                    >
                      {sec.runs}r
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + 9}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="600"
                      fill={isSelected ? '#f8fafc' : '#475569'}
                    >
                      {sec.zone}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="wagon-sector-list">
              {wagon.sectors.map((sec) => (
                <button
                  key={sec.zone}
                  type="button"
                  className={selectedSector === sec.zone ? 'wagon-sector-row active' : 'wagon-sector-row'}
                  onClick={() => setSelectedSector((prev) => (prev === sec.zone ? null : sec.zone))}
                >
                  <div>
                    <strong>{sec.zone}</strong>
                    <span className="field-hint" style={{ display: 'block', fontSize: '0.74rem' }}>
                      {sec.fours}×4 · {sec.sixes}×6 · {sec.shots} scoring shots
                    </span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{sec.runs} runs</strong>
                    <span className="field-hint" style={{ display: 'block', fontSize: '0.74rem' }}>
                      {sec.sharePct}%
                    </span>
                  </div>
                </button>
              ))}
              <p className="field-hint" style={{ margin: '0.35rem 0 0', fontSize: '0.74rem' }}>
                {wagon.note}
              </p>
            </div>
          </div>
        </section>

        {/* #10 Bowling Heat Map */}
        <section className="card" aria-labelledby="heatmap-heading">
          <div className="card-header">
            <h2 id="heatmap-heading" className="card-title">
              <Target size={16} aria-hidden="true" color="#d97706" />
              <span>Bowling Pitch Heat Map</span>
            </h2>
            <span className="badge">
              Off: {heat.offSideBalls} · Leg: {heat.legSideBalls}
            </span>
          </div>

          <div className="heatmap-summary-strip">
            <span>
              <strong>Off Side:</strong> {heat.offSideBalls} balls{' '}
              {'●'.repeat(Math.min(6, Math.max(1, Math.round(heat.offSideBalls / 2))))}
            </span>
            <span>
              <strong>Middle:</strong> {heat.middleBalls} balls
            </span>
            <span>
              <strong>Leg Side:</strong> {heat.legSideBalls} balls{' '}
              {'●'.repeat(Math.min(6, Math.max(1, Math.round(heat.legSideBalls / 2))))}
            </span>
          </div>

          <div className="heatmap-grid" role="grid" aria-label="Bowling pitch line and length zones">
            <div className="heatmap-corner" />
            <div className="heatmap-col-hdr">Off Side</div>
            <div className="heatmap-col-hdr">Middle</div>
            <div className="heatmap-col-hdr">Leg Side</div>

            {(['Yorker', 'Full', 'Good', 'Short'] as const).map((len) => (
              <React.Fragment key={len}>
                <div className="heatmap-row-hdr">{len}</div>
                {(['Off Side', 'Middle', 'Leg Side'] as const).map((side) => {
                  const zone = heat.zones.find((z) => z.length === len && z.side === side);
                  const count = zone?.balls ?? 0;
                  const intensity = count / maxHeatBalls;
                  const bg =
                    count === 0
                      ? '#f8fafc'
                      : intensity >= 0.65
                        ? '#fecaca'
                        : intensity >= 0.35
                          ? '#fed7aa'
                          : '#fef3c7';
                  return (
                    <div
                      key={`${len}-${side}`}
                      className="heatmap-cell"
                      style={{ background: bg }}
                      title={`${side} ${len}: ${count} balls, ${zone?.runs ?? 0} runs, ${zone?.wickets ?? 0} wkts`}
                    >
                      <strong>{count}b</strong>
                      <span>
                        {zone?.runs ?? 0}r{zone && zone.wickets > 0 ? ` · ${zone.wickets}w` : ''}
                      </span>
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
          <p className="field-hint" style={{ margin: '0.5rem 0 0', fontSize: '0.74rem' }}>
            {heat.note}
          </p>
        </section>
      </div>

      {/* #11 AI Match Report + Printable PDF Export */}
      <section className="card match-report-card" aria-labelledby="report-heading">
        <div className="card-header">
          <h2 id="report-heading" className="card-title">
            <FileText size={16} aria-hidden="true" color="#059669" />
            <span>AI Match Report · {match.shortTitle ?? match.id}</span>
          </h2>
          <button
            type="button"
            className="btn btn-secondary no-print"
            onClick={() => window.print()}
          >
            <Printer size={15} aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        </div>

        <p style={{ margin: '0 0 0.75rem', fontWeight: 700, fontSize: '0.98rem' }}>
          {report.headline}
        </p>

        <div className="report-grid">
          <article className="report-box">
            <h3>Summary</h3>
            <p>{report.summary}</p>
            <p style={{ marginTop: '0.45rem' }}>
              <strong>Winning Reason:</strong> {report.winningReason}
            </p>
            <p style={{ marginTop: '0.3rem' }}>
              <strong>Turning Point:</strong> {report.turningPoint}
            </p>
          </article>

          <article className="report-box">
            <h3>Key Moments</h3>
            <ul>
              {report.keyMoments.map((moment, idx) => (
                <li key={idx}>{moment}</li>
              ))}
            </ul>
          </article>

          <article className="report-box">
            <h3>Top Performers</h3>
            <p>
              <strong>Top Batter:</strong>{' '}
              {report.topBatter
                ? `${report.topBatter.playerName} — ${report.topBatter.runs} (${report.topBatter.balls}b, SR ${report.topBatter.strikeRate})`
                : 'Awaiting batting stats'}
            </p>
            <p style={{ marginTop: '0.4rem' }}>
              <strong>Top Bowler:</strong>{' '}
              {report.topBowler
                ? `${report.topBowler.bowlerName} — ${report.topBowler.wickets}/${report.topBowler.runsConceded} (${report.topBowler.overs} ov, Econ ${report.topBowler.economy})`
                : 'Awaiting bowling figures'}
            </p>
          </article>
        </div>
      </section>
    </div>
  );
}
