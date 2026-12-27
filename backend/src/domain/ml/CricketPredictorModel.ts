import type { BallEntity, BallOutcome, MatchEntity, PlayerStatsEntity } from '../entities/Match';
import type { PredictionBucket } from '../entities/Prediction';
import modelBundle from './trainedCricketModel.json';

interface MlpLayer {
  weights: number[][];
  bias: number[];
  activation: string;
}

export interface LiveMatchMlInsights {
  modelName: string;
  dataset: string;
  trainedOnMatches: number;
  trainingScope: string;
  calibrationNote: string;
  projectedTotal: number;
  projectedRange: { low: number; high: number };
  nextOverNumber: number | null;
  recommendedBucket: PredictionBucket | null;
  bucketProbabilities: Record<PredictionBucket, number>;
  runsLast5: number;
  wicketsLast5: number;
  projectedScoreMae: number;
  bucketModelAccuracy: number;
}

function forwardMlp(
  features: number[],
  mean: number[],
  std: number[],
  layers: MlpLayer[],
): number[] {
  let vec = features.map((val, idx) => (val - mean[idx]) / (std[idx] || 1));

  for (const layer of layers) {
    const outDim = layer.bias.length;
    const z = new Array<number>(outDim);

    for (let j = 0; j < outDim; j++) {
      let sum = layer.bias[j];
      for (let i = 0; i < vec.length; i++) {
        sum += vec[i] * layer.weights[i][j];
      }
      z[j] = sum;
    }

    if (layer.activation === 'relu') {
      vec = z.map((v) => (v > 0 ? v : 0));
    } else if (layer.activation === 'softmax') {
      const maxZ = Math.max(...z);
      const exps = z.map((v) => Math.exp(v - maxZ));
      const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
      vec = exps.map((v) => v / sumExp);
    } else {
      vec = z;
    }
  }

  return vec;
}

/**
 * Pure TypeScript ML inference engine loading weights trained from data.csv (no Python runtime required).
 */
export class CricketPredictorModel {
  predictProjectedTotal(input: {
    runs: number;
    wickets: number;
    overNumber: number;
    ballNumber: number;
    runsLast5: number;
    wicketsLast5: number;
    strikerRuns: number;
    nonStrikerRuns: number;
    maxOvers?: number;
  }): { projectedTotal: number; low: number; high: number } {
    const totalBallsMax = Math.max(6, (input.maxOvers ?? 20) * 6);
    const actualBallsBowled = Math.max(
      0,
      Math.min(totalBallsMax, input.overNumber * 6 + input.ballNumber),
    );

    // Scale non-20-over matches cleanly into the 20-over trained domain, then scale back if custom maxOvers.
    const scaleTo20 = 120 / totalBallsMax;
    const scaledBallsBowled = actualBallsBowled * scaleTo20;
    const scaledBallsRemaining = Math.max(0, 120 - scaledBallsBowled);
    const wicketsInHand = Math.max(0, 10 - input.wickets);
    const oversElapsed = Math.max(scaledBallsBowled / 6, 1 / 6);
    const scaledRuns = input.runs * scaleTo20;
    const crr = scaledRuns / oversElapsed;
    const parRemaining = crr * (scaledBallsRemaining / 6);
    const resourceRatio = (wicketsInHand / 10) * (scaledBallsRemaining / 120);

    const features = [
      scaledRuns,
      input.wickets,
      scaledBallsBowled,
      scaledBallsRemaining,
      wicketsInHand,
      crr,
      input.runsLast5 * scaleTo20,
      input.wicketsLast5,
      input.strikerRuns * scaleTo20,
      input.nonStrikerRuns * scaleTo20,
      parRemaining,
      resourceRatio,
    ];

    const [rawPred20] = forwardMlp(
      features,
      modelBundle.projectedScoreModel.mean,
      modelBundle.projectedScoreModel.std,
      modelBundle.projectedScoreModel.layers as MlpLayer[],
    );

    const rawPredScaledBack = rawPred20 / scaleTo20;
    const remainingBalls = Math.max(0, totalBallsMax - actualBallsBowled);
    const projectedTotal = Math.max(
      input.runs,
      Math.min(input.runs + remainingBalls * 6, Math.round(rawPredScaledBack)),
    );

    const mae = modelBundle.projectedScoreModel.metrics.mlpTestMaeOvers5Plus;
    const spread = Math.max(4, Math.round((mae * (remainingBalls / 120)) / scaleTo20));

    return {
      projectedTotal,
      low: Math.max(input.runs, projectedTotal - spread),
      high: projectedTotal + spread,
    };
  }

  predictNextOverBucket(input: {
    runs: number;
    wickets: number;
    targetOver: number;
    runsLast5: number;
    wicketsLast5: number;
    strikerRuns: number;
    nonStrikerRuns: number;
  }): {
    recommendedBucket: PredictionBucket;
    probabilities: Record<PredictionBucket, number>;
  } {
    const ballsBowled = Math.max(0, input.targetOver * 6);
    const ballsRemaining = Math.max(0, 120 - ballsBowled);
    const wicketsInHand = Math.max(0, 10 - input.wickets);
    const oversElapsed = Math.max(ballsBowled / 6, 1);
    const crr = ballsBowled > 0 ? input.runs / oversElapsed : 7.5;
    const isPowerplay = input.targetOver < 6 ? 1 : 0;
    const isDeath = input.targetOver >= 15 ? 1 : 0;

    const features = [
      input.runs,
      input.wickets,
      input.targetOver,
      ballsRemaining,
      wicketsInHand,
      crr,
      input.runsLast5,
      input.wicketsLast5,
      input.strikerRuns,
      input.nonStrikerRuns,
      isPowerplay,
      isDeath,
    ];

    const probs = forwardMlp(
      features,
      modelBundle.overBucketModel.mean,
      modelBundle.overBucketModel.std,
      modelBundle.overBucketModel.layers as MlpLayer[],
    );

    const classes = modelBundle.overBucketModel.classes as PredictionBucket[];
    let bestIdx = 1;
    let bestProb = -1;
    const probabilities: Record<PredictionBucket, number> = {
      '0-5': 0,
      '6-10': 0,
      '11+': 0,
    };

    classes.forEach((cls, idx) => {
      const pct = Math.round((probs[idx] ?? 0) * 100);
      probabilities[cls] = pct;
      if ((probs[idx] ?? 0) > bestProb) {
        bestProb = probs[idx] ?? 0;
        bestIdx = idx;
      }
    });

    // Normalize rounded percentages to sum cleanly to 100
    const diff = 100 - (probabilities['0-5'] + probabilities['6-10'] + probabilities['11+']);
    probabilities[classes[bestIdx]] += diff;

    return {
      recommendedBucket: classes[bestIdx],
      probabilities,
    };
  }

  getEmpiricalBallWeights(): ReadonlyArray<{ outcome: BallOutcome; weight: number }> {
    const pct = modelBundle.empiricalBallWeights.percentages;
    return [
      { outcome: 0, weight: pct['0'] },
      { outcome: 1, weight: pct['1'] },
      { outcome: 2, weight: pct['2'] },
      { outcome: 3, weight: pct['3'] },
      { outcome: 4, weight: pct['4'] },
      { outcome: 6, weight: pct['6'] },
      { outcome: 'W', weight: pct.W },
    ];
  }

  getMetadata() {
    return {
      dataset: modelBundle.metadata.dataset,
      totalMatches: modelBundle.metadata.totalMatches,
      projectedScoreArchitecture: modelBundle.projectedScoreModel.selectedArchitecture,
      projectedScoreMae: modelBundle.projectedScoreModel.metrics.mlpTestMaeOvers5Plus,
      bucketModelAccuracy: modelBundle.overBucketModel.metrics.testAccuracy,
    };
  }
}

const sharedPredictor = new CricketPredictorModel();

/**
 * Computes rolling last-5-over context and live ML score + over-bucket predictions cleanly.
 */
export function buildLiveMatchMlInsights(params: {
  match: MatchEntity;
  recentBalls: BallEntity[];
  battingStats: PlayerStatsEntity[];
}): LiveMatchMlInsights {
  const { match, recentBalls, battingStats } = params;
  const inningsBalls = recentBalls
    .filter((b) => b.matchCycle === match.matchCycle && b.innings === match.innings)
    .slice(-30);

  const runsLast5 = inningsBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);
  const wicketsLast5 = inningsBalls.filter((b) => b.wicket).length;

  const strikerRuns = battingStats.find((p) => p.playerName === match.currentBatsman)?.runs ?? 0;
  const nonStrikerRuns = battingStats.find((p) => p.playerName === match.nonStriker)?.runs ?? 0;

  const scoreProj = sharedPredictor.predictProjectedTotal({
    runs: match.runs,
    wickets: match.wickets,
    overNumber: match.overNumber,
    ballNumber: match.ballNumber,
    runsLast5,
    wicketsLast5,
    strikerRuns,
    nonStrikerRuns,
    maxOvers: match.maxOvers,
  });

  const nextOver = match.ballNumber === 0 ? match.overNumber : match.overNumber + 1;
  const hasNextOver = nextOver < match.maxOvers;
  const overAdvice = hasNextOver
    ? sharedPredictor.predictNextOverBucket({
        runs: match.runs,
        wickets: match.wickets,
        targetOver: nextOver,
        runsLast5,
        wicketsLast5,
        strikerRuns,
        nonStrikerRuns,
      })
    : null;

  const meta = sharedPredictor.getMetadata();

  return {
    modelName: meta.projectedScoreArchitecture,
    dataset: meta.dataset,
    trainedOnMatches: meta.totalMatches,
    trainingScope: `${meta.dataset} (${meta.totalMatches} matches) applied across T20 fixtures`,
    calibrationNote:
      'Estimates reflect historical IPL patterns and are not calibrated probabilities for other tournaments or formats.',
    projectedTotal: scoreProj.projectedTotal,
    projectedRange: { low: scoreProj.low, high: scoreProj.high },
    nextOverNumber: hasNextOver ? nextOver : null,
    recommendedBucket: overAdvice?.recommendedBucket ?? null,
    bucketProbabilities: overAdvice?.probabilities ?? { '0-5': 0, '6-10': 0, '11+': 0 },
    runsLast5,
    wicketsLast5,
    projectedScoreMae: meta.projectedScoreMae,
    bucketModelAccuracy: meta.bucketModelAccuracy,
  };
}
