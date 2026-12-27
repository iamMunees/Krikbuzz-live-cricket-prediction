import type { Request, Response } from 'express';
import type { PredictionApplicationService } from '../../../application/services/PredictionApplicationService';
import { UnauthorizedError } from '../../../shared/errors/AppError';
import { toLeaderboardResponseDtoList, toPredictionResponseDto } from '../dtos/PredictionResponse';

/**
 * Thin HTTP controller for submitting predictions and fetching live leaderboards.
 */
export function createPredictionController(predictionService: PredictionApplicationService) {
  return {
    submitPrediction: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const prediction = await predictionService.submitPrediction({
        userId: req.user.id,
        matchId: req.body.matchId,
        overNumber: req.body.overNumber,
        bucket: req.body.bucket,
      });

      res.status(201).json({
        success: true,
        prediction: toPredictionResponseDto(prediction),
      });
    },

    listMyPredictions: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : 'demo';
      const predictions = await predictionService.getUserPredictions(req.user.id, matchId);

      res.status(200).json({
        success: true,
        predictions: predictions.map(toPredictionResponseDto),
      });
    },

    getLeaderboard: async (req: Request, res: Response): Promise<void> => {
      const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : 'demo';
      const limitRaw = req.query.limit;
      const limit =
        typeof limitRaw === 'string' && !Number.isNaN(Number(limitRaw))
          ? Math.min(Math.max(1, Number(limitRaw)), 100)
          : 20;

      const entries = await predictionService.getLeaderboard(matchId, limit);

      res.status(200).json({
        success: true,
        matchId,
        leaderboard: toLeaderboardResponseDtoList(entries),
      });
    },

    getDistribution: async (req: Request, res: Response): Promise<void> => {
      const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : 'demo';
      const overRaw = req.query.overNumber;
      const overNumber =
        typeof overRaw === 'string' && !Number.isNaN(Number(overRaw)) ? Number(overRaw) : undefined;

      const distribution = await predictionService.getDistribution(matchId, overNumber);
      res.status(200).json({
        success: true,
        matchId,
        ...distribution,
      });
    },
  };
}
