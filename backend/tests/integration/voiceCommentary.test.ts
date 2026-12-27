import express from 'express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { VoiceCommentaryService } from '../../src/application/services/VoiceCommentaryService';
import { classifyVoiceWorthyEvent, normalizeLang } from '../../src/domain/VoiceCommentaryPipeline';
import type { IAIProvider } from '../../src/infrastructure/ai/providers/IAIProvider';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { createMatchRouter } from '../../src/interfaces/http/routes/v1/match.routes';

describe('Multi-Language AI Voice Commentary, Styles, Personalities & Audio Cache', () => {
  it('translates single base English commentary across 6 languages with shared translation & audio cache', async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new EventBus();
    const simulator = new SimulatorApplicationService(repo, repo, bus);
    await simulator.ensureDemoMatch();

    await simulator.simulateBall({ forcedOutcome: 1 }); // Routine single -> shouldSpeak false
    await simulator.simulateBall({ forcedOutcome: 4 }); // Boundary -> shouldSpeak true (FOUR)
    await simulator.simulateBall({ forcedOutcome: 6 }); // Six -> shouldSpeak true (SIX)
    await simulator.simulateBall({ forcedOutcome: 'W' }); // Wicket -> shouldSpeak true (WICKET)
    await simulator.simulateBall({ forcedOutcome: 'W' }); // Consecutive wicket -> HAT_TRICK

    let translateCalls = 0;
    const translatorProvider: IAIProvider = {
      name: 'test-translator',
      async generateText(req) {
        translateCalls += 1;
        if (req.userPrompt.includes('Tamil')) {
          return {
            text: 'அற்புதமான கவர் டிரைவ்! நான்கு ரன்கள் கிடைத்துள்ளன.',
            provider: 'test-translator',
            model: 'flash',
            latencyMs: 5,
          };
        }
        return {
          text: 'शानदार कवर ड्राइव! बेहतरीन चौका!',
          provider: 'test-translator',
          model: 'flash',
          latencyMs: 5,
        };
      },
    };

    const voiceService = new VoiceCommentaryService(translatorProvider);
    const router = express.Router();
    router.use(
      '/matches',
      createMatchRouter({
        matchQueryRepo: repo,
        matchCommandRepo: repo,
        ballQueryRepo: repo,
        voiceCommentaryService: voiceService,
      }),
    );
    const app = createApp({ enableHttpLogger: false, extraApiRouter: router });

    // Config endpoint exposes 6 languages, 5 styles, 4 generic personalities, 4 voices
    const cfgRes = await request(app).get('/api/v1/matches/demo/commentary/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.languages.map((l: { code: string }) => l.code)).toEqual([
      'en',
      'ta',
      'hi',
      'te',
      'kn',
      'ml',
    ]);
    expect(cfgRes.body.styles).toHaveLength(5);
    expect(cfgRes.body.personalities).toHaveLength(4);
    expect(cfgRes.body.voices).toHaveLength(4);

    // First Tamil request translates once per ball; second Tamil request hits cache (0 extra AI calls)
    const taFirst = await request(app).get(
      '/api/v1/matches/demo/commentary?lang=ta&style=energetic&personality=excited-presenter&limit=5',
    );
    expect(taFirst.status).toBe(200);
    expect(translateCalls).toBe(5);
    const callsAfterFirst = translateCalls;

    const taSecond = await request(app).get(
      '/api/v1/matches/demo/commentary?lang=ta&style=energetic&personality=excited-presenter&limit=5',
    );
    expect(taSecond.status).toBe(200);
    expect(translateCalls).toBe(callsAfterFirst);
    expect(
      taSecond.body.items.every((i: { translatedBy: string }) => i.translatedBy === 'cache'),
    ).toBe(true);

    // Verify important-events-only speech gate
    const bySeq = new Map<number, { shouldSpeak: boolean; eventTag: string | null }>(
      taSecond.body.items.map(
        (item: { seq: number; shouldSpeak: boolean; eventTag: string | null }) => [item.seq, item],
      ),
    );
    expect(bySeq.get(1)?.shouldSpeak).toBe(false);
    expect(bySeq.get(2)?.eventTag).toBe('FOUR');
    expect(bySeq.get(3)?.eventTag).toBe('SIX');
    expect(bySeq.get(4)?.eventTag).toBe('WICKET');
    expect(bySeq.get(5)?.eventTag).toBe('HAT_TRICK');

    // Audio cache endpoint returns MISS then HIT with X-Audio-Cache header
    const audioMiss = await request(app).get(
      '/api/v1/matches/demo/balls/2/audio?lang=ta&style=energetic&personality=excited-presenter&voice=female',
    );
    expect(audioMiss.status).toBe(200);
    expect(audioMiss.headers['x-audio-cache']).toBe('MISS');
    expect(audioMiss.body.audio.bcp47).toBe('ta-IN');
    expect(audioMiss.body.audio.shouldSpeak).toBe(true);

    const audioHit = await request(app).get(
      '/api/v1/matches/demo/balls/2/audio?lang=ta&style=energetic&personality=excited-presenter&voice=female',
    );
    expect(audioHit.status).toBe(200);
    expect(audioHit.headers['x-audio-cache']).toBe('HIT');
    expect(audioHit.body.cacheHit).toBe(true);

    // Fallback native-script templates work cleanly when AI provider is offline/mock
    const offlineVoiceService = new VoiceCommentaryService(null);
    const balls = await repo.getLatestBalls('demo', 5);
    const teItem = await offlineVoiceService.renderBallCommentary({
      ball: balls.find((b) => b.seq === 2)!,
      lang: 'te',
      style: 'funny',
      personality: 'classic-analyst',
    });
    expect(teItem.translatedBy).toBe('native-template');
    expect(teItem.bcp47).toBe('te-IN');
    expect(teItem.text.length).toBeGreaterThan(5);

    expect(normalizeLang('ta-IN')).toBe('ta');
    expect(normalizeLang('ml-IN')).toBe('ml');
    expect(normalizeLang('fr-FR')).toBe('en');

    const routineCheck = classifyVoiceWorthyEvent({
      ball: balls.find((b) => b.seq === 1)!,
    });
    expect(routineCheck.shouldSpeak).toBe(false);
  });
});
