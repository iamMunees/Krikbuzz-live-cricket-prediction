import type { Request, Response } from 'express';
import {
  buildMatchPlayersSeed,
  getConfiguredLiveMatchIds,
  getMatchCatalog,
  getMatchContextConfig,
  getUpcomingMatchConfigs,
} from '../../../config/matches';
import { computeMatchIntelligence } from '../../../domain/MatchInsightsEngine';
import { buildLiveMatchMlInsights } from '../../../domain/ml/CricketPredictorModel';
import type {
  IBallQueryRepository,
  IMatchCommandRepository,
  IMatchQueryRepository,
} from '../../../domain/repositories/IMatchRepository';
import { NotFoundError } from '../../../shared/errors/AppError';
import { toBallResponseDto } from '../dtos/BallResponse';
import {
  toMatchDetailResponseDto,
  toMatchResponseDto,
  toUpcomingMatchDetailDto,
  toUpcomingMatchSummaryDto,
} from '../dtos/MatchResponse';

/**
 * Thin HTTP controller for match scoreboard and ball history queries.
 */
export function createMatchController(params: {
  matchQueryRepo: IMatchQueryRepository;
  matchCommandRepo: IMatchCommandRepository;
  ballQueryRepo: IBallQueryRepository;
  getOnlineFans?: () => number;
  ballIntervalMs?: number;
}) {
  const intervalMs = params.ballIntervalMs ?? 3000;

  return {
    listMatches: async (_req: Request, res: Response): Promise<void> => {
      const catalog = getMatchCatalog();
      const liveIds = getConfiguredLiveMatchIds();
      for (const cfg of catalog) {
        const scheduledAt = cfg.scheduledAtIso
          ? new Date(cfg.scheduledAtIso)
          : cfg.scheduleState === 'UPCOMING'
            ? new Date(
                Date.UTC(2026, 11, 26, 12, 0, 0) +
                  (cfg.scheduledStartOffsetMinutes ?? 120) * 60_000,
              )
            : null;
        const defaults = {
          status: cfg.scheduleState,
          scheduledAt,
          maxOvers: cfg.maxOvers,
          maxWickets: cfg.maxWickets,
          currentBatsman: cfg.battingLineup[0],
          nonStriker: cfg.battingLineup[1],
          currentBowler: cfg.bowlingAttack[0],
        };
        if (params.matchCommandRepo.ensureMatch) {
          await params.matchCommandRepo.ensureMatch(cfg.id, defaults);
        } else if (cfg.id === 'demo') {
          await params.matchCommandRepo.ensureDemoMatch(defaults);
        }
      }

      const matches = await params.matchQueryRepo.listAll();
      const catalogOrder = new Map(catalog.map((entry, idx) => [entry.id, idx]));
      const sortedMatches = [...matches].sort(
        (a, b) => (catalogOrder.get(a.id) ?? 99) - (catalogOrder.get(b.id) ?? 99),
      );
      const activeMatches = sortedMatches.filter((m) => m.status !== 'UPCOMING');
      const persistedUpcoming = sortedMatches.filter((m) => m.status === 'UPCOMING');
      const persistedMap = new Map(sortedMatches.map((m) => [m.id, m]));
      const upcomingDtos =
        persistedUpcoming.length > 0
          ? persistedUpcoming.map((m) => toUpcomingMatchSummaryDto(getMatchContextConfig(m.id), m))
          : getUpcomingMatchConfigs()
              .filter((u) => {
                const existing = persistedMap.get(u.id);
                return !existing || existing.status === 'UPCOMING';
              })
              .map((u) => toUpcomingMatchSummaryDto(u, persistedMap.get(u.id)));

      res.status(200).json({
        success: true,
        defaultMatchId: liveIds[0] ?? activeMatches[0]?.id ?? 'demo',
        matches: activeMatches.map((m) => toMatchResponseDto(m, intervalMs)),
        upcomingMatches: upcomingDtos,
      });
    },

    getMatchById: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? 'demo');
      let match = await params.matchQueryRepo.findById(matchId);
      const catalogEntry = getMatchCatalog().find((c) => c.id === matchId);
      if (!match && (matchId === 'demo' || catalogEntry)) {
        const cfg = catalogEntry ?? getMatchContextConfig(matchId);
        const scheduledAt = cfg.scheduledAtIso
          ? new Date(cfg.scheduledAtIso)
          : cfg.scheduleState === 'UPCOMING'
            ? new Date(
                Date.UTC(2026, 11, 26, 12, 0, 0) +
                  (cfg.scheduledStartOffsetMinutes ?? 120) * 60_000,
              )
            : null;
        const defaults = {
          status: cfg.scheduleState,
          scheduledAt,
          maxOvers: cfg.maxOvers,
          maxWickets: cfg.maxWickets,
          currentBatsman: cfg.battingLineup[0],
          nonStriker: cfg.battingLineup[1],
          currentBowler: cfg.bowlingAttack[0],
        };
        match = params.matchCommandRepo.ensureMatch
          ? await params.matchCommandRepo.ensureMatch(matchId, defaults)
          : await params.matchCommandRepo.ensureDemoMatch(defaults);
      }
      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      if (match.status === 'UPCOMING') {
        const cfg = catalogEntry ?? getMatchContextConfig(matchId);
        res.status(200).json({
          success: true,
          match: toUpcomingMatchDetailDto(cfg, intervalMs, match),
        });
        return;
      }

      const [battingStats, bowlingStats, inningsSummaries, recentBalls, storedPlayers] =
        await Promise.all([
          params.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
          params.matchQueryRepo.getBowlerStats(match.id, match.matchCycle, match.innings),
          params.matchQueryRepo.getInningsSummaries(match.id, match.matchCycle),
          params.ballQueryRepo.getLatestBalls(match.id, 120),
          params.matchQueryRepo.getMatchPlayers
            ? params.matchQueryRepo.getMatchPlayers(match.id)
            : Promise.resolve([]),
        ]);

      let players = storedPlayers;
      if (players.length === 0 && params.matchCommandRepo.syncMatchPlayers) {
        const cfg = getMatchContextConfig(match.id);
        players = await params.matchCommandRepo.syncMatchPlayers(
          match.id,
          buildMatchPlayersSeed(cfg),
        );
      }

      const mlInsights = buildLiveMatchMlInsights({
        match,
        recentBalls: recentBalls.slice(0, 30),
        battingStats,
      });
      const intelligence = computeMatchIntelligence({
        match,
        cycleBalls: recentBalls,
        battingStats,
        bowlingStats,
        mlInsights,
      });

      res.status(200).json({
        success: true,
        match: toMatchDetailResponseDto({
          match,
          battingStats,
          bowlingStats,
          inningsSummaries,
          players,
          onlineFans: params.getOnlineFans?.() ?? 0,
          mlInsights,
          intelligence,
          ballIntervalMs: intervalMs,
        }),
      });
    },

    getMatchReport: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? 'demo');
      const match = await params.matchQueryRepo.findById(matchId);
      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      const [battingStats, bowlingStats, recentBalls] = await Promise.all([
        params.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
        params.matchQueryRepo.getBowlerStats(match.id, match.matchCycle, match.innings),
        params.ballQueryRepo.getLatestBalls(match.id, 150),
      ]);

      const mlInsights = buildLiveMatchMlInsights({
        match,
        recentBalls: recentBalls.slice(0, 30),
        battingStats,
      });
      const intelligence = computeMatchIntelligence({
        match,
        cycleBalls: recentBalls,
        battingStats,
        bowlingStats,
        mlInsights,
      });

      res.status(200).json({
        success: true,
        matchId: match.id,
        report: intelligence.matchReport,
        intelligence,
      });
    },

    getMatchMlInsights: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? 'demo');
      const match = await params.matchQueryRepo.findById(matchId);
      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      const [battingStats, recentBalls] = await Promise.all([
        params.matchQueryRepo.getPlayerStats(match.id, match.matchCycle, match.innings),
        params.ballQueryRepo.getLatestBalls(match.id, 30),
      ]);

      const insights = buildLiveMatchMlInsights({ match, recentBalls, battingStats });
      res.status(200).json({
        success: true,
        matchId: match.id,
        insights,
      });
    },

    getMatchBalls: async (req: Request, res: Response): Promise<void> => {
      const matchId = String(req.params.id ?? req.query.matchId ?? 'demo');
      const match = await params.matchQueryRepo.findById(matchId);
      const upcomingFixture = !match
        ? getUpcomingMatchConfigs().find((u) => u.id === matchId)
        : undefined;
      if (upcomingFixture || match?.status === 'UPCOMING') {
        res.status(200).json({
          success: true,
          matchId,
          balls: [],
        });
        return;
      }

      if (!match) {
        throw new NotFoundError(`Match ${matchId} not found`);
      }

      const sinceRaw = req.query.since;
      const limitRaw = req.query.limit;
      const cycleFilter = req.query.cycle === 'current';
      const orderAsc = req.query.order === 'asc';
      const limit =
        typeof limitRaw === 'string' && !Number.isNaN(Number(limitRaw))
          ? Math.min(Math.max(1, Number(limitRaw)), 500)
          : 50;

      const fetchLimit = cycleFilter ? Math.min(500, Math.max(limit, 240)) : limit;
      let balls =
        typeof sinceRaw === 'string' && !Number.isNaN(Number(sinceRaw))
          ? await params.ballQueryRepo.getBallsSince(matchId, Number(sinceRaw), fetchLimit)
          : await params.ballQueryRepo.getLatestBalls(matchId, fetchLimit);

      if (cycleFilter) {
        balls = balls.filter((b) => b.matchCycle === match.matchCycle);
      }
      if (orderAsc) {
        balls = [...balls].sort((a, b) => a.seq - b.seq);
      }
      balls = balls.slice(0, limit);

      res.status(200).json({
        success: true,
        matchId,
        matchCycle: match.matchCycle,
        balls: balls.map(toBallResponseDto),
      });
    },
  };
}
