import type { MatchEntity } from './entities/Match';
import type { PredictionBucket } from './entities/Prediction';

const BUCKET_ORDER: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

/**
 * Pure domain rules for prediction windows, run-bucket classification, and scoring.
 */
export class PredictionEngine {
  /**
   * Determines whether predictions for targetOverNumber are still open before its first legal ball.
   */
  isOverOpenForPrediction(match: MatchEntity, targetOverNumber: number): boolean {
    if (match.status !== 'LIVE') return false;
    if (targetOverNumber < 0 || targetOverNumber >= match.maxOvers) return false;

    if (targetOverNumber > match.overNumber) return true;
    return targetOverNumber === match.overNumber && match.ballNumber === 0;
  }

  /**
   * Maps total runs scored in an over into its target prediction bucket.
   */
  classifyRunsToBucket(overRuns: number): PredictionBucket {
    if (overRuns <= 5) return '0-5';
    if (overRuns <= 10) return '6-10';
    return '11+';
  }

  /**
   * Awards 10 pts for exact bucket match, 3 pts for adjacent bucket, and 0 pts otherwise.
   */
  scorePrediction(
    predicted: PredictionBucket,
    actualOverRuns: number,
  ): { points: number; isCorrect: boolean; actualBucket: PredictionBucket } {
    const actualBucket = this.classifyRunsToBucket(actualOverRuns);
    const diff = Math.abs(BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actualBucket));

    if (diff === 0) {
      return { points: 10, isCorrect: true, actualBucket };
    }
    if (diff === 1) {
      return { points: 3, isCorrect: false, actualBucket };
    }
    return { points: 0, isCorrect: false, actualBucket };
  }
}
