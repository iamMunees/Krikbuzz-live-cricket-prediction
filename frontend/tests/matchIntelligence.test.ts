import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveLiveMatchIntelligence } from '../services/matchInsightsClient.ts';
import { formatTurningPointAlert } from '../services/notifications.ts';
import type { BallItem, MatchDetail } from '../types/cricket.ts';

describe('Client Match Intelligence & Turning-Point Alerts', () => {
  const sampleMatch: MatchDetail = {
    id: 'demo',
    status: 'LIVE',
    title: 'India vs Australia',
    shortTitle: 'IND vs AUS',
    homeTeam: { code: 'IND', name: 'India', accentColor: '#047857' },
    awayTeam: { code: 'AUS', name: 'Australia', accentColor: '#1d4ed8' },
    matchCycle: 1,
    innings: 1,
    innings1Runs: 0,
    innings1Wickets: 0,
    runs: 38,
    wickets: 1,
    overs: '4.0',
    overNumber: 4,
    ballNumber: 0,
    currentBatsman: 'Virat Kohli',
    nonStriker: 'Rohit Sharma',
    currentBowler: 'Pat Cummins',
    partnershipRuns: 24,
    partnershipBalls: 14,
    maxOvers: 20,
    maxWickets: 10,
    updatedAt: new Date().toISOString(),
  };

  const sampleBalls: BallItem[] = [
    {
      seq: 19,
      over: 3,
      ball: 1,
      runs: 1,
      wicket: false,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 29,
      scoreWickets: 1,
    },
    {
      seq: 20,
      over: 3,
      ball: 2,
      runs: 4,
      wicket: false,
      batsmanName: 'Rohit Sharma',
      bowlerName: 'Pat Cummins',
      scoreRuns: 33,
      scoreWickets: 1,
    },
    {
      seq: 21,
      over: 3,
      ball: 3,
      runs: 0,
      wicket: false,
      batsmanName: 'Rohit Sharma',
      bowlerName: 'Pat Cummins',
      scoreRuns: 33,
      scoreWickets: 1,
    },
    {
      seq: 22,
      over: 3,
      ball: 4,
      runs: 4,
      wicket: false,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 37,
      scoreWickets: 1,
    },
    {
      seq: 23,
      over: 3,
      ball: 5,
      runs: 1,
      wicket: false,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 38,
      scoreWickets: 1,
    },
  ];

  it('computes momentum, win probability, player form blocks, and over comparison', () => {
    const intel = deriveLiveMatchIntelligence(sampleMatch, sampleBalls);
    assert.equal(intel.momentum.battingTeamCode, 'IND');
    assert.equal(
      intel.winProbability.battingTeamWinPct + intel.winProbability.bowlingTeamWinPct,
      100,
    );
    const kohliForm = intel.playerForm.find((p) => p.playerName === 'Virat Kohli');
    assert.ok(kohliForm);
    assert.equal(kohliForm.lastFiveBalls.length, 3);
    assert.deepEqual(kohliForm.formBlocks, ['good', 'hot', 'good']);
    assert.equal(intel.ballComparison.currentOverRuns, 10);
  });

  it('triggers Big Turning Point alert when RR drops below 7 after completed over', () => {
    const alert = formatTurningPointAlert({
      seq: 18,
      over: 2,
      ball: 6,
      runs: 0,
      wicket: false,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 18,
      scoreWickets: 1,
    });
    assert.ok(alert);
    assert.equal(alert.title, 'Big Turning Point!');
    assert.match(alert.body, /RR dropped below 7/);
  });
});
