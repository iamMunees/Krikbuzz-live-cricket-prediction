import { getMatchContextConfig } from '../../config/matches';
import type { BallOutcome } from '../../domain/entities/Match';
import type { IMatchCommandRepository } from '../../domain/repositories/IMatchRepository';
import type { IAuditCommandRepository } from '../../infrastructure/repositories/AuditCommandRepository';
import type { SimulatorApplicationService } from './SimulatorApplicationService';

export type SimulateAction = 'step' | 'pause' | 'resume' | 'reset';

/**
 * Application service for privileged admin simulator controls, metrics, and audit logging.
 */
export class AdminApplicationService {
  constructor(
    private readonly simulatorService: SimulatorApplicationService,
    private readonly matchCommandRepo: IMatchCommandRepository,
    private readonly auditRepo: IAuditCommandRepository,
  ) {}

  async controlSimulation(params: {
    adminUserId: string;
    matchId?: string;
    action?: SimulateAction;
    outcome?: BallOutcome;
    maxOvers?: number;
    ipAddress?: string;
  }) {
    const action = params.action ?? 'step';
    const matchId = params.matchId?.trim() || 'demo';

    await this.auditRepo.recordAction({
      adminUserId: params.adminUserId,
      action: `simulate:${action}`,
      details: { matchId, outcome: params.outcome, maxOvers: params.maxOvers },
      ipAddress: params.ipAddress,
    });

    if (params.maxOvers !== undefined) {
      await this.matchCommandRepo.updateMatchStatus(matchId, { maxOvers: params.maxOvers });
    }

    if (action === 'pause') {
      this.simulatorService.pause();
      if (this.matchCommandRepo.setSimulatorPaused) {
        await this.matchCommandRepo.setSimulatorPaused(matchId, true);
      }
      return { action, paused: true };
    }

    if (action === 'resume') {
      this.simulatorService.resume();
      if (this.matchCommandRepo.setSimulatorPaused) {
        await this.matchCommandRepo.setSimulatorPaused(matchId, false);
      }
      return { action, paused: false };
    }

    if (action === 'reset') {
      const cfg = getMatchContextConfig(matchId);
      const match = this.matchCommandRepo.resetMatch
        ? await this.matchCommandRepo.resetMatch(matchId, {
            currentBatsman: cfg.battingLineup[0],
            nonStriker: cfg.battingLineup[1],
            currentBowler: cfg.bowlingAttack[0],
          })
        : await this.matchCommandRepo.resetDemoMatch();
      return { action, match };
    }

    const result = await this.simulatorService.simulateBall({
      matchId,
      forcedOutcome: params.outcome,
      ignorePause: true,
    });

    return {
      action,
      ballSeq: result?.ball.seq ?? null,
      match: result?.match ?? null,
    };
  }
}
