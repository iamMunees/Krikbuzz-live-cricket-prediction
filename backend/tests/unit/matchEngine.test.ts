import { MatchEngine } from '../../src/domain/MatchEngine';
import { ScoreCalculator } from '../../src/domain/ScoreCalculator';
import { formatOversDisplay, type MatchEntity } from '../../src/domain/entities/Match';

function createBaseMatch(overrides: Partial<MatchEntity> = {}): MatchEntity {
  return {
    id: 'demo',
    status: 'LIVE',
    matchCycle: 1,
    innings: 1,
    innings1Runs: 0,
    innings1Wickets: 0,
    runs: 0,
    wickets: 0,
    overNumber: 0,
    ballNumber: 0,
    currentBatsman: 'Virat Kohli',
    nonStriker: 'Rohit Sharma',
    currentBowler: 'Jasprit Bumrah',
    partnershipRuns: 0,
    partnershipBalls: 0,
    maxOvers: 20,
    maxWickets: 10,
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('Cricket Domain: MatchEngine & ScoreCalculator (Stage 3 TC-5..TC-9)', () => {
  const calculator = new ScoreCalculator(new MatchEngine());

  it('TC-5: adds 4 runs to 10/0 -> 14/0', () => {
    const match = createBaseMatch({ runs: 10, wickets: 0, overNumber: 1, ballNumber: 2 });
    const result = calculator.applyBall(match, 4);

    expect(result.recordedBall.runs).toBe(4);
    expect(result.nextMatchState.runs).toBe(14);
    expect(result.nextMatchState.wickets).toBe(0);
    expect(result.nextMatchState.overNumber).toBe(1);
    expect(result.nextMatchState.ballNumber).toBe(3);
  });

  it('TC-6: increments wickets on Wicket (25/1 -> 25/2)', () => {
    const match = createBaseMatch({ runs: 25, wickets: 1, overNumber: 4, ballNumber: 2 });
    const result = calculator.applyBall(match, 'W');

    expect(result.recordedBall.wicket).toBe(true);
    expect(result.nextMatchState.runs).toBe(25);
    expect(result.nextMatchState.wickets).toBe(2);
    expect(result.nextMatchState.overNumber).toBe(4);
    expect(result.nextMatchState.ballNumber).toBe(3);
  });

  it('TC-7: rolls 6 legal balls 0.1..0.6 cleanly to 1.0 (never 0.7)', () => {
    let match = createBaseMatch();
    const recordedBalls: string[] = [];

    for (let i = 0; i < 6; i++) {
      const res = calculator.applyBall(match, 1);
      recordedBalls.push(formatOversDisplay(res.recordedBall.over, res.recordedBall.ball));
      match = { ...match, ...res.nextMatchState };
    }

    expect(recordedBalls).toEqual(['0.1', '0.2', '0.3', '0.4', '0.5', '0.6']);
    expect(formatOversDisplay(match.overNumber, match.ballNumber)).toBe('1.0');
  });

  it('TC-8 & TC-9: completes innings after 120 legal balls (20 overs) and resets demo after 2nd innings', () => {
    let match = createBaseMatch();
    let innings1Ended = false;

    for (let i = 0; i < 120; i++) {
      const res = calculator.applyBall(match, 1);
      if (res.inningsEnded) {
        innings1Ended = true;
        expect(res.endedInningsSnapshot?.innings).toBe(1);
        expect(res.endedInningsSnapshot?.runs).toBe(120);
        expect(res.matchRestarted).toBe(false);
      }
      match = { ...match, ...res.nextMatchState };
    }

    expect(innings1Ended).toBe(true);
    expect(match.innings).toBe(2);
    expect(match.runs).toBe(0);
    expect(match.wickets).toBe(0);
    expect(match.innings1Runs).toBe(120);

    let restarted = false;
    for (let i = 0; i < 120; i++) {
      const res = calculator.applyBall(match, 0);
      if (res.matchRestarted) {
        restarted = true;
        expect(res.previousCycle).toBe(1);
      }
      match = { ...match, ...res.nextMatchState };
    }

    expect(restarted).toBe(true);
    expect(match.matchCycle).toBe(2);
    expect(match.innings).toBe(1);
    expect(match.runs).toBe(0);
    expect(match.status).toBe('LIVE');
  });
});
