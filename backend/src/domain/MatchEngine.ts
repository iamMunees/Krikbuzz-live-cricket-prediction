import type { BallOutcome } from './entities/Match';
import { CricketPredictorModel } from './ml/CricketPredictorModel';

export const BATTING_LINEUP = [
  'Virat Kohli',
  'Rohit Sharma',
  'Shubman Gill',
  'Suryakumar Yadav',
  'KL Rahul',
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Kuldeep Yadav',
  'Mohammed Siraj',
  'Jasprit Bumrah',
] as const;

export const BOWLING_ATTACK = [
  'Jasprit Bumrah',
  'Mohammed Shami',
  'Arshdeep Singh',
  'Kuldeep Yadav',
  'Hardik Pandya',
] as const;

interface WeightedOutcome {
  outcome: BallOutcome;
  weight: number;
}

const DEFAULT_EMPIRICAL_WEIGHTS: readonly WeightedOutcome[] =
  new CricketPredictorModel().getEmpiricalBallWeights();

/**
 * Generates realistic cricket ball outcomes using empirical probabilities trained from data.csv.
 */
export class MatchEngine {
  private readonly weights: readonly WeightedOutcome[];
  private readonly totalWeight: number;

  constructor(
    private readonly randomFn: () => number = Math.random,
    weights: readonly WeightedOutcome[] = DEFAULT_EMPIRICAL_WEIGHTS,
  ) {
    this.weights = weights;
    this.totalWeight = this.weights.reduce((sum, item) => sum + item.weight, 0);
  }

  generateBallOutcome(): BallOutcome {
    const roll = this.randomFn() * this.totalWeight;
    let cumulative = 0;

    for (const entry of this.weights) {
      cumulative += entry.weight;
      if (roll < cumulative) {
        return entry.outcome;
      }
    }

    return 0;
  }

  pickNextBatsman(wicketsAfterFall: number, lineup: readonly string[] = BATTING_LINEUP): string {
    const activeLineup = lineup.length > 0 ? lineup : BATTING_LINEUP;
    const nextIndex = Math.min(wicketsAfterFall + 1, activeLineup.length - 1);
    return activeLineup[nextIndex];
  }

  pickNextBowler(completedOverNumber: number, attack: readonly string[] = BOWLING_ATTACK): string {
    const activeAttack = attack.length > 0 ? attack : BOWLING_ATTACK;
    return activeAttack[completedOverNumber % activeAttack.length];
  }
}
