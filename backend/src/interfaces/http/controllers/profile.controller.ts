import type { Request, Response } from 'express';
import type { ProfileApplicationService } from '../../../application/services/ProfileApplicationService';
import { UnauthorizedError } from '../../../shared/errors/AppError';

/**
 * Thin HTTP controller for fan profile, favorite team preference, and achievements.
 */
export function createProfileController(profileService: ProfileApplicationService) {
  return {
    getMe: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const data = await profileService.getMyProfile(req.user.id);
      res.status(200).json({
        success: true,
        ...data,
      });
    },

    updateMe: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const data = await profileService.updateMyProfile(req.user.id, {
        name: req.body.name,
        favoriteTeam: req.body.favoriteTeam,
        incrementMatchesWatched: req.body.incrementMatchesWatched,
      });
      res.status(200).json({
        success: true,
        ...data,
      });
    },
  };
}
