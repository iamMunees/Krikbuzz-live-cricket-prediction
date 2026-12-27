import express from 'express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { AskMatchApplicationService } from '../../src/application/services/AskMatchApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import {
  CricketPredictorModel,
  buildLiveMatchMlInsights,
} from '../../src/domain/ml/CricketPredictorModel';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { createAskController } from '../../src/interfaces/http/controllers/ask.controller';
import { createMatchRouter } from '../../src/interfaces/http/routes/v1/match.routes';
import { validateAskBody } from '../../src/interfaces/http/validators/ask.validator';

describe('Local ML Predictor trained on data.csv (CricketPredictorModel)', () => {
  const predictor = new CricketPredictorModel();

  it('loads data.csv model metadata and empirical ball outcome weights accurately', () => {
    const meta = predictor.getMetadata();
    expect(meta.dataset).toBe('data.csv');
    expect(meta.totalMatches).toBe(617);
    expect(meta.projectedScoreMae).toBeGreaterThan(0);

    const weights = predictor.getEmpiricalBallWeights();
    expect(weights).toHaveLength(7);
    const totalWeight = weights.reduce((sum, w) => sum + w.weight, 0);
    expect(totalWeight).toBeCloseTo(100, 0);
  });

  it('predicts realistic bounded final totals and calibrated next-over bucket probabilities', () => {
    const strongStart = predictor.predictProjectedTotal({
      runs: 92,
      wickets: 1,
      overNumber: 10,
      ballNumber: 0,
      runsLast5: 50,
      wicketsLast5: 0,
      strikerRuns: 45,
      nonStrikerRuns: 32,
      maxOvers: 20,
    });
    expect(strongStart.projectedTotal).toBeGreaterThanOrEqual(140);
    expect(strongStart.projectedTotal).toBeLessThanOrEqual(240);
    expect(strongStart.low).toBeLessThanOrEqual(strongStart.projectedTotal);
    expect(strongStart.high).toBeGreaterThanOrEqual(strongStart.projectedTotal);

    const bucketPred = predictor.predictNextOverBucket({
      runs: 120,
      wickets: 3,
      targetOver: 16,
      runsLast5: 48,
      wicketsLast5: 1,
      strikerRuns: 35,
      nonStrikerRuns: 18,
    });
    expect(['0-5', '6-10', '11+']).toContain(bucketPred.recommendedBucket);
    const pctSum =
      bucketPred.probabilities['0-5'] +
      bucketPred.probabilities['6-10'] +
      bucketPred.probabilities['11+'];
    expect(pctSum).toBe(100);
  });

  it('exposes mlInsights on GET /api/v1/matches/demo, /ml-insights, and Ask the Match', async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const sim = new SimulatorApplicationService(repo, repo, bus);
    await sim.ensureDemoMatch();
    for (let i = 0; i < 6; i++) {
      await sim.simulateBall({ forcedOutcome: 4 });
    }

    const match = (await repo.findById('demo'))!;
    const balls = await repo.getLatestBalls('demo', 30);
    const batters = await repo.getPlayerStats('demo', 1, 1);
    const directInsights = buildLiveMatchMlInsights({
      match,
      recentBalls: balls,
      battingStats: batters,
    });
    expect(directInsights.runsLast5).toBe(24);
    expect(directInsights.projectedTotal).toBeGreaterThanOrEqual(24);

    const mockProvider: IAIProvider = {
      name: 'mock',
      async generateText() {
        return { text: 'mock', provider: 'mock', model: 'mock-v1', latencyMs: 1 };
      },
    };
    const askService = new AskMatchApplicationService(repo, mockProvider, bus, {
      ballQueryRepo: repo,
    });
    const askController = createAskController(askService);

    const router = express.Router();
    router.use(
      '/matches',
      createMatchRouter({
        matchQueryRepo: repo,
        matchCommandRepo: repo,
        ballQueryRepo: repo,
        askHandler: [validateAskBody, askController.askMatch],
      }),
    );
    const app = createApp({ enableHttpLogger: false, extraApiRouter: router });

    const matchRes = await request(app).get('/api/v1/matches/demo');
    expect(matchRes.status).toBe(200);
    expect(matchRes.body.match.mlInsights.trainedOnMatches).toBe(617);

    const insightsRes = await request(app).get('/api/v1/matches/demo/ml-insights');
    expect(insightsRes.status).toBe(200);
    expect(insightsRes.body.insights.runsLast5).toBe(24);

    const askProj = await request(app)
      .post('/api/v1/matches/demo/ask')
      .send({ question: 'What is the projected score?' });
    expect(askProj.status).toBe(200);
    expect(askProj.body.answer).toContain('617 matches');

    const askBucket = await request(app)
      .post('/api/v1/matches/demo/ask')
      .send({ question: 'Which bucket should I predict for next over?' });
    expect(askBucket.status).toBe(200);
    expect(askBucket.body.answer).toContain('Over 1');
  });
});
