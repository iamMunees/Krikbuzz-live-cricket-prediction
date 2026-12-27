'use client';

import React from 'react';
import { CalendarClock, MapPin, Radio } from 'lucide-react';
import { useMatch } from '@/contexts/MatchContext';

export function MatchStrip() {
  const { selectedMatchId, liveMatches, upcomingMatches, selectMatch } = useMatch();

  if (liveMatches.length === 0 && upcomingMatches.length === 0) {
    return null;
  }

  return (
    <section className="match-strip" aria-label="Match center selector and upcoming fixtures">
      <div className="match-strip-scroll">
        {liveMatches.map((m) => {
          const active = selectedMatchId === m.id;
          const label = m.shortTitle ?? `${m.homeTeam?.code ?? 'T1'} vs ${m.awayTeam?.code ?? 'T2'}`;
          const battingCode =
            m.innings === 2 ? (m.awayTeam?.code ?? 'TEAM 2') : (m.homeTeam?.code ?? 'TEAM 1');
          return (
            <button
              key={m.id}
              type="button"
              className={active ? 'match-pill match-pill-active' : 'match-pill'}
              aria-pressed={active}
              onClick={() => selectMatch(m.id)}
            >
              <span className="match-pill-top">
                <span className="badge badge-live" style={{ padding: '0.1rem 0.45rem', fontSize: '0.68rem' }}>
                  <Radio size={11} aria-hidden="true" />
                  <span>LIVE</span>
                </span>
                <span className="match-pill-comp">{m.competition ?? m.format ?? 'T20'}</span>
              </span>
              <span className="match-pill-main">
                <strong>{label}</strong>
                <span className="match-pill-score">
                  {battingCode} {m.runs}/{m.wickets} ({m.overs})
                </span>
              </span>
              {m.venue && (
                <span className="match-pill-meta">
                  <MapPin size={11} aria-hidden="true" />
                  <span>{m.venue}</span>
                </span>
              )}
            </button>
          );
        })}

        {upcomingMatches.map((u) => {
          const active = selectedMatchId === u.id;
          const scheduledLabel = u.scheduledAt
            ? `${new Date(u.scheduledAt).toISOString().slice(11, 16)} UTC`
            : u.startTimeLabel;
          return (
            <button
              key={u.id}
              type="button"
              className={
                active ? 'match-pill match-pill-upcoming match-pill-active' : 'match-pill match-pill-upcoming'
              }
              aria-pressed={active}
              onClick={() => selectMatch(u.id)}
            >
              <span className="match-pill-top">
                <span className="badge" style={{ padding: '0.1rem 0.45rem', fontSize: '0.68rem' }}>
                  <CalendarClock size={11} aria-hidden="true" />
                  <span>UPCOMING</span>
                </span>
                <span className="match-pill-comp">{u.competition}</span>
              </span>
              <span className="match-pill-main">
                <strong>{u.shortTitle}</strong>
                <span className="match-pill-time">{scheduledLabel}</span>
              </span>
              <span className="match-pill-meta">
                <MapPin size={11} aria-hidden="true" />
                <span>{u.venue}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
