import { Router, type RequestHandler } from 'express';
import type { VoiceCommentaryService } from '../../../../application/services/VoiceCommentaryService';
import type {
  IBallQueryRepository,
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../../../domain/repositories/IMatchRepository';
import { createCommentaryController } from '../../controllers/commentary.controller';
import { createMatchController } from '../../controllers/match.controller';

/**
 * Creates match read routes (GET /, GET /:id, GET /:id/balls, commentary & audio cache) and optional Ask Match mount.
 */
export function createMatchRouter(params: {
  matchQueryRepo: IMatchQueryRepository;
  matchCommandRepo: IMatchCommandRepository;
  ballQueryRepo: IBallQueryRepository;
  voiceCommentaryService?: VoiceCommentaryService;
  askHandler?: RequestHandler[];
  getOnlineFans?: () => number;
  ballIntervalMs?: number;
}): Router {
  const router = Router();
  const controller = createMatchController(params);

  router.get('/', controller.listMatches);
  router.get('/:id', controller.getMatchById);
  router.get('/:id/balls', controller.getMatchBalls);
  router.get('/:id/ml-insights', controller.getMatchMlInsights);
  router.get('/:id/report', controller.getMatchReport);

  if (params.voiceCommentaryService) {
    const commentaryController = createCommentaryController({
      voiceCommentaryService: params.voiceCommentaryService,
      matchQueryRepo: params.matchQueryRepo,
      ballQueryRepo: params.ballQueryRepo,
    });
    router.get('/:id/commentary/config', commentaryController.getConfig);
    router.get('/:id/commentary', commentaryController.getTranslatedCommentary);
    router.get('/:id/balls/:seq/audio', commentaryController.getBallAudio);
  }

  if (params.askHandler && params.askHandler.length > 0) {
    router.post('/:id/ask', ...params.askHandler);
  }

  return router;
}
