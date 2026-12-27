import type { LeaderboardEntryEntity } from './entities/Prediction';

/**
 * Deterministic leaderboard ranking calculator (points -> correctPredictions -> earliest timestamp).
 */
export class LeaderboardCalculator {
  sortEntries<
    T extends Pick<
      LeaderboardEntryEntity,
      'totalPoints' | 'correctPredictions' | 'earliestPredictionAt'
    >,
  >(entries: T[]): T[] {
    return [...entries].sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) {
        return b.totalPoints - a.totalPoints;
      }
      if (b.correctPredictions !== a.correctPredictions) {
        return b.correctPredictions - a.correctPredictions;
      }
      return a.earliestPredictionAt.getTime() - b.earliestPredictionAt.getTime();
    });
  }
}
