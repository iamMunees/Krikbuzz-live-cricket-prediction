import { LeaderboardCalculator } from '../../src/domain/LeaderboardCalculator';
import { PredictionEngine } from '../../src/domain/PredictionEngine';
import type { MatchEntity } from '../../src/domain/entities/Match';

function makeMatch(overNumber: number, ballNumber: number): MatchEntity {
  return {
    id: 'demo',
    status: 'LIVE',
    matchCycle: 1,
    innings: 1,
    innings1Runs: 0,
    innings1Wickets: 0,
    runs: 40,
    wickets: 1,
    overNumber,
    ballNumber,
    currentBatsman: 'Virat Kohli',
    nonStriker: 'Rohit Sharma',
    currentBowler: 'Jasprit Bumrah',
    partnershipRuns: 10,
    partnershipBalls: 8,
    maxOvers: 20,
    maxWickets: 10,
    updatedAt: new Date(),
  };
}

describe('PredictionEngine & LeaderboardCalculator (Stage 5 TC-5..TC-7, TC-9)', () => {
  const engine = new PredictionEngine();
  const leaderboardCalc = new LeaderboardCalculator();

  it('allows prediction at 5.5 and 6.0 for over 6, then locks at 6.1', () => {
    expect(engine.isOverOpenForPrediction(makeMatch(5, 5), 6)).toBe(true);
    expect(engine.isOverOpenForPrediction(makeMatch(6, 0), 6)).toBe(true);
    expect(engine.isOverOpenForPrediction(makeMatch(6, 1), 6)).toBe(false);
    expect(engine.isOverOpenForPrediction(makeMatch(7, 0), 6)).toBe(false);
  });

  it('TC-5..TC-7: awards 10 for exact, 3 for adjacent, and 0 for opposite bucket', () => {
    expect(engine.scorePrediction('6-10', 8)).toEqual({
      points: 10,
      isCorrect: true,
      actualBucket: '6-10',
    });

    expect(engine.scorePrediction('11+', 8)).toEqual({
      points: 3,
      isCorrect: false,
      actualBucket: '6-10',
    });

    expect(engine.scorePrediction('0-5', 12)).toEqual({
      points: 0,
      isCorrect: false,
      actualBucket: '11+',
    });
  });

  it('TC-9: breaks ties deterministically by points -> correctPredictions -> earliestPredictionAt', () => {
    const t1 = new Date('2026-01-01T10:00:00Z');
    const t2 = new Date('2026-01-01T10:00:05Z');

    const sorted = leaderboardCalc.sortEntries([
      { userId: 'u-late', totalPoints: 20, correctPredictions: 2, earliestPredictionAt: t2 },
      { userId: 'u-early', totalPoints: 20, correctPredictions: 2, earliestPredictionAt: t1 },
      {
        userId: 'u-fewer-correct',
        totalPoints: 20,
        correctPredictions: 1,
        earliestPredictionAt: t1,
      },
      { userId: 'u-leader', totalPoints: 30, correctPredictions: 3, earliestPredictionAt: t2 },
    ]);

    expect(sorted.map((s) => s.userId)).toEqual([
      'u-leader',
      'u-early',
      'u-late',
      'u-fewer-correct',
    ]);
  });
});
