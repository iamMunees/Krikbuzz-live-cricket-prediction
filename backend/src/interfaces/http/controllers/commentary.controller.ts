import type { Request, Response } from 'express';
import type { VoiceCommentaryService } from '../../../application/services/VoiceCommentaryService';
import type {
  IBallQueryRepository,
  IMatchQueryRepository,
} from '../../../domain/repositories/IMatchRepository';
import { NotFoundError } from '../../../shared/errors/AppError';

/**
 * Thin HTTP controller for multi-language commentary translation, styles, personalities,
 * important-event voice gating, and shared audio metadata caching.
 */
export function createCommentaryController(params: {
  voiceCommentaryService: VoiceCommentaryService;
  matchQueryRepo: IMatchQueryRepository;
  ballQueryRepo: IBallQueryRepository;
}) {
  return {
    getConfig: (_req: Request, res: Response): void => {
      res.status(200).json({
        success: true,
        ...params.voiceCommentaryService.getConfig(),
      });
    },

    getTranslatedCommentary: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? 'demo');
      const match = await params.matchQueryRepo.findById(matchId);
      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      const limitRaw = req.query.limit;
      const limit =
        typeof limitRaw === 'string' && !Number.isNaN(Number(limitRaw))
          ? Math.min(Math.max(1, Number(limitRaw)), 50)
          : 14;

      const lang = typeof req.query.lang === 'string' ? req.query.lang : 'en';
      const style = typeof req.query.style === 'string' ? req.query.style : 'classic';
      const personality =
        typeof req.query.personality === 'string' ? req.query.personality : 'classic-analyst';

      const ballsDesc = await params.ballQueryRepo.getLatestBalls(matchId, limit);
      const items = await params.voiceCommentaryService.renderBallList({
        ballsDesc,
        match,
        lang,
        style,
        personality,
      });

      res.status(200).json({
        success: true,
        matchId,
        lang,
        style,
        personality,
        items,
        cacheStats: params.voiceCommentaryService.getCacheStats(),
      });
    },

    getBallAudio: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? 'demo');
      const seq = Number(req.params.seq);
      if (!Number.isInteger(seq) || seq <= 0) {
        throw new NotFoundError('Invalid ball sequence number');
      }

      const match = await params.matchQueryRepo.findById(matchId);
      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      const recent = await params.ballQueryRepo.getLatestBalls(matchId, 120);
      const asc = [...recent].sort((a, b) => a.seq - b.seq);
      const idx = asc.findIndex((b) => b.seq === seq);
      if (idx === -1) {
        throw new NotFoundError(`Ball seq ${seq} not found for match ${matchId}`);
      }

      const { entry, cacheHit } = await params.voiceCommentaryService.getOrCreateAudioEntry({
        ball: asc[idx],
        match,
        previousBallsAsc: asc.slice(0, idx),
        lang: typeof req.query.lang === 'string' ? req.query.lang : 'en',
        style: typeof req.query.style === 'string' ? req.query.style : 'classic',
        personality:
          typeof req.query.personality === 'string' ? req.query.personality : 'classic-analyst',
        voice: typeof req.query.voice === 'string' ? req.query.voice : 'male',
      });

      res.setHeader('X-Audio-Cache', cacheHit ? 'HIT' : 'MISS');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(200).json({
        success: true,
        cacheHit,
        audio: entry,
      });
    },
  };
}
