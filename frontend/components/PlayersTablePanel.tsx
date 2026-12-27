'use client';

import React, { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import type { MatchDetail, MatchPlayer } from '@/types/cricket';

interface PlayersTablePanelProps {
  match: MatchDetail | null;
  loading: boolean;
}

export function PlayersTablePanel({ match, loading }: PlayersTablePanelProps) {
  const [teamFilter, setTeamFilter] = useState<string>('ALL');

  const homeTeam = match?.homeTeam ?? { code: 'HOM', name: 'Home XI', accentColor: '#047857' };
  const awayTeam = match?.awayTeam ?? { code: 'AWY', name: 'Away XI', accentColor: '#1d4ed8' };

  const players: MatchPlayer[] = useMemo(() => {
    if (match?.players && match.players.length > 0) {
      return match.players;
    }

    const fallback: MatchPlayer[] = [];
    (match?.battingLineup ?? []).forEach((name, idx) => {
      fallback.push({
        playerName: name,
        teamCode: match?.innings === 2 ? awayTeam.code : homeTeam.code,
        teamName: match?.innings === 2 ? awayTeam.name : homeTeam.name,
        role: 'Batter',
        battingOrder: idx + 1,
        isCaptain: idx === 0,
      });
    });
    (match?.bowlingAttack ?? []).forEach((name, idx) => {
      fallback.push({
        playerName: name,
        teamCode: match?.innings === 2 ? homeTeam.code : awayTeam.code,
        teamName: match?.innings === 2 ? homeTeam.name : awayTeam.name,
        role: 'Bowler',
        battingOrder: idx + 1,
        isCaptain: false,
      });
    });
    return fallback;
  }, [match, homeTeam.code, homeTeam.name, awayTeam.code, awayTeam.name]);

  const homeCount = useMemo(
    () => players.filter((p) => p.teamCode === homeTeam.code).length,
    [players, homeTeam.code],
  );
  const awayCount = useMemo(
    () => players.filter((p) => p.teamCode === awayTeam.code).length,
    [players, awayTeam.code],
  );

  const visiblePlayers = useMemo(() => {
    const filtered =
      teamFilter === 'ALL' ? players : players.filter((p) => p.teamCode === teamFilter);
    return [...filtered].sort((a, b) => {
      if (a.teamCode !== b.teamCode) {
        if (a.teamCode === homeTeam.code) return -1;
        if (b.teamCode === homeTeam.code) return 1;
        return a.teamCode.localeCompare(b.teamCode);
      }
      return (a.battingOrder ?? 99) - (b.battingOrder ?? 99);
    });
  }, [players, teamFilter, homeTeam.code]);

  const battingByName = useMemo(() => {
    const map = new Map<string, NonNullable<MatchDetail['battingStats']>[number]>();
    for (const stat of match?.battingStats ?? []) {
      map.set(stat.playerName, stat);
    }
    return map;
  }, [match?.battingStats]);

  const bowlingByName = useMemo(() => {
    const map = new Map<string, NonNullable<MatchDetail['bowlingStats']>[number]>();
    for (const stat of match?.bowlingStats ?? []) {
      map.set(stat.bowlerName, stat);
    }
    return map;
  }, [match?.bowlingStats]);

  const activeBattingCode = match?.innings === 2 ? awayTeam.code : homeTeam.code;
  const activeBowlingCode = match?.innings === 2 ? homeTeam.code : awayTeam.code;

  return (
    <section className="card" aria-labelledby="players-heading">
      <div className="card-header">
        <h2 id="players-heading" className="card-title">
          <Users size={16} aria-hidden="true" color="var(--text-success)" />
          <span>Players &amp; Teams</span>
        </h2>
        <span className="badge">{players.length} players</span>
      </div>

      {loading && !match ? (
        <ul className="scroll-list skeleton" aria-busy="true" inert aria-hidden="true">
          <li>Player Name · Team · Role · Match Figures</li>
          <li>Player Name · Team · Role · Match Figures</li>
          <li>Player Name · Team · Role · Match Figures</li>
        </ul>
      ) : players.length === 0 ? (
        <div className="empty-state">Team squads will appear once match data loads.</div>
      ) : (
        <>
          <div className="players-filter-bar" role="group" aria-label="Filter players by team">
            <button
              type="button"
              className={teamFilter === 'ALL' ? 'players-filter-btn is-active' : 'players-filter-btn'}
              aria-pressed={teamFilter === 'ALL'}
              onClick={() => setTeamFilter('ALL')}
            >
              All ({players.length})
            </button>
            <button
              type="button"
              className={
                teamFilter === homeTeam.code
                  ? 'players-filter-btn is-active'
                  : 'players-filter-btn'
              }
              aria-pressed={teamFilter === homeTeam.code}
              onClick={() => setTeamFilter(homeTeam.code)}
            >
              {homeTeam.code} · {homeTeam.name} ({homeCount})
            </button>
            <button
              type="button"
              className={
                teamFilter === awayTeam.code
                  ? 'players-filter-btn is-active'
                  : 'players-filter-btn'
              }
              aria-pressed={teamFilter === awayTeam.code}
              onClick={() => setTeamFilter(awayTeam.code)}
            >
              {awayTeam.code} · {awayTeam.name} ({awayCount})
            </button>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="players-table-caption"
            className="table-wrapper"
            style={{ maxBlockSize: '23rem' }}
          >
            <table className="data-table responsive-stacked-table players-table">
              <caption id="players-table-caption" className="visually-hidden">
                Match squad players, team names, roles, and live stats
              </caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">Team</th>
                  <th scope="col">Role</th>
                  <th scope="col">Match Stats</th>
                </tr>
              </thead>
              <tbody>
                {visiblePlayers.map((p) => {
                  const isLiveMatch = match?.status === 'LIVE';
                  const isStriker =
                    isLiveMatch &&
                    p.teamCode === activeBattingCode &&
                    match?.currentBatsman === p.playerName;
                  const isNonStriker =
                    isLiveMatch &&
                    p.teamCode === activeBattingCode &&
                    match?.nonStriker === p.playerName;
                  const isCurrentBowler =
                    isLiveMatch &&
                    p.teamCode === activeBowlingCode &&
                    match?.currentBowler === p.playerName;

                  const batStat =
                    p.teamCode === activeBattingCode ? battingByName.get(p.playerName) : undefined;
                  const bowlStat =
                    p.teamCode === activeBowlingCode ? bowlingByName.get(p.playerName) : undefined;

                  const teamColor =
                    p.teamCode === homeTeam.code ? homeTeam.accentColor : awayTeam.accentColor;

                  let statsSummary = match?.status === 'UPCOMING' ? 'Squad' : 'Yet to play';
                  if (batStat) {
                    statsSummary = `${batStat.runs}${batStat.isOut ? '' : '*'} (${batStat.balls}b · ${batStat.fours}x4 · ${batStat.sixes}x6)`;
                  } else if (bowlStat) {
                    statsSummary = `${bowlStat.overs}-0-${bowlStat.runsConceded}-${bowlStat.wickets} (Econ ${bowlStat.economy})`;
                  }

                  return (
                    <tr key={`${p.teamCode}:${p.playerName}`}>
                      <th scope="row" className="players-name-cell">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <span>
                            {p.playerName}
                            {p.isCaptain ? ' (C)' : ''}
                          </span>
                          {isStriker && (
                            <span className="badge badge-live" style={{ padding: '0.05rem 0.4rem', fontSize: '0.66rem' }}>
                              Batting*
                            </span>
                          )}
                          {isNonStriker && (
                            <span className="badge" style={{ padding: '0.05rem 0.4rem', fontSize: '0.66rem' }}>
                              Crease
                            </span>
                          )}
                          {isCurrentBowler && (
                            <span className="badge badge-warn" style={{ padding: '0.05rem 0.4rem', fontSize: '0.66rem' }}>
                              Bowling
                            </span>
                          )}
                          {batStat?.isOut && !isStriker && !isNonStriker && (
                            <span className="badge badge-danger" style={{ padding: '0.05rem 0.4rem', fontSize: '0.66rem' }}>
                              Out
                            </span>
                          )}
                        </span>
                      </th>
                      <td data-label="Team">
                        <span
                          className="team-pill"
                          style={{
                            borderColor: teamColor,
                            color: teamColor,
                          }}
                        >
                          {p.teamCode}
                        </span>{' '}
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                          {p.teamName}
                        </span>
                      </td>
                      <td data-label="Role" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        {p.role}
                      </td>
                      <td data-label="Match Stats" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                        {statsSummary}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
