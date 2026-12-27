import type { Request, Response } from 'express';
import type { AskMatchApplicationService } from '../../../application/services/AskMatchApplicationService';
import type {
  IBallQueryRepository,
  IMatchQueryRepository,
} from '../../../domain/repositories/IMatchRepository';
import { buildCoachOrExplainAnswer } from '../../../infrastructure/ai/context/CoachExplainHelper';
import { toAskResponseDto } from '../dtos/AskResponse';

/**
 * Thin HTTP controller delegating Ask Match, AI Coach, Explain Cricket, and Win Probability queries.
 */
export function createAskController(
  askService: AskMatchApplicationService,
  deps?: {
    matchQueryRepo?: IMatchQueryRepository;
    ballQueryRepo?: IBallQueryRepository;
  },
) {
  return {
    askMatch: async (req: Request, res: Response): Promise<void> => {
      const startMs = Date.now();
      const matchId = String(req.params.id ?? 'demo');
      const question = String(req.body.question ?? '');

      if (deps?.matchQueryRepo && deps?.ballQueryRepo) {
        const match = await deps.matchQueryRepo.findById(matchId);
        if (match) {
          const [balls, battingStats, bowlingStats] = await Promise.all([
            deps.ballQueryRepo.getLatestBalls(match.id, 120),
            deps.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
            deps.matchQueryRepo.getBowlerStats(match.id, match.matchCycle, match.innings),
          ]);
          const coachResult = buildCoachOrExplainAnswer({
            question,
            match,
            balls,
            battingStats,
            bowlingStats,
          });
          if (coachResult) {
            res.status(200).json(
              toAskResponseDto(matchId, {
                answer: coachResult.answer,
                cached: false,
                latencyMs: Math.max(1, Date.now() - startMs),
                provider: 'coach-grounded',
                model: 'deterministic-analytics',
              }),
            );
            return;
          }
        }
      }

      const result = await askService.ask(matchId, question);
      res.status(200).json(toAskResponseDto(matchId, result));
    },
  };
}
