import { z } from 'zod';
import type {
  FeedIngestionApplicationService,
  IngestBallInput,
} from '../../application/services/FeedIngestionApplicationService';
import type { DismissalType, ExtraType } from '../../domain/entities/Match';
import { CircuitBreaker } from '../ai/providers/CircuitBreaker';
import { getLogger } from '../observability/logger';

const feedBallItemSchema = z.object({
  sourceEventId: z.string().trim().min(1).max(128),
  sourceTimestamp: z.string().trim().min(1),
  sequenceHint: z.coerce.number().optional(),
  runsOffBat: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)])
    .default(0),
  extraType: z.enum(['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE']).optional(),
  extras: z.coerce.number().int().min(0).max(20).optional(),
  wicket: z.boolean().optional(),
  dismissalType: z
    .enum(['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', 'OTHER'])
    .optional(),
  outBatter: z.enum(['STRIKER', 'NON_STRIKER']).optional(),
  batsmanName: z.string().trim().min(1).optional(),
  bowlerName: z.string().trim().min(1).optional(),
});

export interface NormalizedFeedDelivery extends Omit<IngestBallInput, 'matchId'> {
  sequenceHint?: number;
}

export interface IFeedProviderAdapter {
  readonly provider: 'generic' | 'cricapi';
  buildRequest(feedUrl: string, apiKey?: string): { url: string; headers: Record<string, string> };
  parsePayload(
    raw: unknown,
    defaultMatchId: string,
  ): { matchId: string; deliveries: NormalizedFeedDelivery[] };
}

/**
 * Adapter for generic JSON ball-feed payloads (`{ matchId, balls: [...] }`).
 */
export class GenericJsonFeedAdapter implements IFeedProviderAdapter {
  public readonly provider = 'generic' as const;

  buildRequest(feedUrl: string, apiKey?: string) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
      headers['x-api-key'] = apiKey;
    }
    return { url: feedUrl, headers };
  }

  parsePayload(raw: unknown, defaultMatchId: string) {
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const dataObj =
      obj?.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null;
    const candidates: unknown[] = Array.isArray(raw)
      ? raw
      : Array.isArray(obj?.balls)
        ? obj.balls
        : Array.isArray(obj?.deliveries)
          ? obj.deliveries
          : Array.isArray(dataObj?.balls)
            ? dataObj.balls
            : [];

    const matchId =
      typeof obj?.matchId === 'string' && obj.matchId.trim() ? obj.matchId.trim() : defaultMatchId;

    const deliveries: NormalizedFeedDelivery[] = [];
    const logger = getLogger();
    for (const item of candidates) {
      const parsed = feedBallItemSchema.safeParse(item);
      if (!parsed.success) {
        logger.warn({ issues: parsed.error.issues }, 'Skipping malformed generic feed delivery');
        continue;
      }
      deliveries.push(parsed.data);
    }

    return { matchId, deliveries };
  }
}

function mapCricApiExtraType(rawType: unknown): ExtraType {
  const val = String(rawType ?? '')
    .trim()
    .toLowerCase();
  if (val === 'w' || val === 'wd' || val === 'wide') return 'WIDE';
  if (val === 'nb' || val === 'noball' || val === 'no_ball') return 'NO_BALL';
  if (val === 'b' || val === 'bye') return 'BYE';
  if (val === 'lb' || val === 'legbye' || val === 'leg_bye') return 'LEG_BYE';
  return 'NONE';
}

function mapCricApiDismissal(rawDismissal: unknown): DismissalType | undefined {
  const val = String(rawDismissal ?? '')
    .trim()
    .toLowerCase();
  if (!val) return undefined;
  if (val.includes('bowled')) return 'BOWLED';
  if (val.includes('caught') || val === 'c') return 'CAUGHT';
  if (val.includes('lbw')) return 'LBW';
  if (val.includes('run out') || val.includes('run_out')) return 'RUN_OUT';
  if (val.includes('stumped')) return 'STUMPED';
  if (val.includes('hit wicket')) return 'HIT_WICKET';
  return 'OTHER';
}

function coerceRunsOffBat(runs: number): 0 | 1 | 2 | 3 | 4 | 6 {
  if (runs === 1 || runs === 2 || runs === 3 || runs === 4 || runs === 6) return runs;
  return runs >= 6 ? 6 : 0;
}

/**
 * Adapter for CricAPI / CricketData v1 ball-by-ball JSON responses (`match_bbb` / `{ status, data: { id, bbb } }`).
 */
export class CricApiFeedAdapter implements IFeedProviderAdapter {
  public readonly provider = 'cricapi' as const;

  buildRequest(feedUrl: string, apiKey?: string) {
    const parsedUrl = new URL(feedUrl);
    if (apiKey && !parsedUrl.searchParams.has('apikey')) {
      parsedUrl.searchParams.set('apikey', apiKey);
    }
    return {
      url: parsedUrl.toString(),
      headers: { Accept: 'application/json' },
    };
  }

  parsePayload(raw: unknown, defaultMatchId: string) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('CricAPI response must be a JSON object');
    }
    const obj = raw as Record<string, unknown>;
    if (obj.status === 'failure') {
      throw new Error(typeof obj.reason === 'string' ? obj.reason : 'CricAPI returned failure');
    }

    const data =
      obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;
    const rawDeliveries = Array.isArray(data.bbb)
      ? data.bbb
      : Array.isArray(data.balls)
        ? data.balls
        : [];
    const matchId =
      typeof data.matchId === 'string' && data.matchId.trim()
        ? data.matchId.trim()
        : defaultMatchId;

    const deliveries: NormalizedFeedDelivery[] = [];
    for (const item of rawDeliveries) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const sourceEventId = String(b.id ?? b.eventId ?? b.n ?? '').trim();
      const sourceTimestamp = String(b.dateTimeGMT ?? b.timestamp ?? '').trim();
      if (!sourceEventId || !sourceTimestamp || Number.isNaN(Date.parse(sourceTimestamp))) {
        continue;
      }

      const rawExtraType = mapCricApiExtraType(b.extraType ?? b.penalty ?? b.extrasType);
      const rawRuns = Number(b.runs ?? b.runsOffBat ?? 0);
      const rawExtras =
        b.extraRuns !== undefined || b.extras !== undefined
          ? Number(b.extraRuns ?? b.extras ?? 0)
          : undefined;

      const batsmanObj =
        b.batsman && typeof b.batsman === 'object' ? (b.batsman as Record<string, unknown>) : null;
      const bowlerObj =
        b.bowler && typeof b.bowler === 'object' ? (b.bowler as Record<string, unknown>) : null;

      const overNum = typeof b.over === 'number' ? b.over : 0;
      const ballNum = typeof b.ball === 'number' ? b.ball : 0;
      const seqHint = typeof b.n === 'number' ? b.n : overNum * 10 + ballNum;

      const isWicket = Boolean(b.wicket ?? b.isWicket ?? b.dismissal);
      const dismissal = mapCricApiDismissal(b.dismissal ?? b.dismissalType);
      const outBatter =
        b.outBatter === 'NON_STRIKER' ||
        String(b.outBatsmanRole ?? '').toLowerCase() === 'non_striker'
          ? 'NON_STRIKER'
          : isWicket
            ? 'STRIKER'
            : undefined;

      deliveries.push({
        sourceEventId,
        sourceTimestamp,
        sequenceHint: seqHint,
        runsOffBat: coerceRunsOffBat(rawRuns),
        extraType: rawExtraType,
        ...(rawExtras !== undefined && !Number.isNaN(rawExtras)
          ? { extras: Math.max(0, rawExtras) }
          : {}),
        wicket: isWicket,
        ...(dismissal ? { dismissalType: dismissal } : {}),
        ...(outBatter ? { outBatter } : {}),
        batsmanName:
          typeof batsmanObj?.name === 'string'
            ? batsmanObj.name
            : typeof b.batsmanName === 'string'
              ? b.batsmanName
              : undefined,
        bowlerName:
          typeof bowlerObj?.name === 'string'
            ? bowlerObj.name
            : typeof b.bowlerName === 'string'
              ? b.bowlerName
              : undefined,
      });
    }

    return { matchId, deliveries };
  }
}

export interface ExternalFeedHealthStatus {
  provider: 'generic' | 'cricapi';
  configured: boolean;
  healthy: boolean;
  stale: boolean;
  circuitOpen: boolean;
  consecutiveFailures: number;
  lastPollAt: string | null;
  lastSuccessfulPollAt: string | null;
  lastEventTimestamp: string | null;
  lastError: string | null;
  totalIngested: number;
  duplicatesSkipped: number;
  staleOrOutOfOrderSkipped: number;
}

export interface ExternalFeedPollerOptions {
  feedUrl: string;
  matchId: string;
  provider?: 'generic' | 'cricapi';
  adapter?: IFeedProviderAdapter;
  apiKey?: string;
  timeoutMs?: number;
  staleThresholdMs?: number;
  failureThreshold?: number;
  resetTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Polls a real/configured HTTP cricket data provider with chronological ordering,
 * duplicate suppression, stale-feed detection, and circuit-breaker outage recovery.
 */
export class ExternalFeedPoller {
  private readonly adapter: IFeedProviderAdapter;
  private readonly breaker: CircuitBreaker;
  private readonly staleThresholdMs: number;
  private readonly startedAtMs = Date.now();

  private lastPollAtMs: number | null = null;
  private lastSuccessfulPollAtMs: number | null = null;
  private lastEventTimestampMs: number | null = null;
  private consecutiveFailures = 0;
  private lastError: string | null = null;
  private totalIngested = 0;
  private duplicatesSkipped = 0;
  private staleOrOutOfOrderSkipped = 0;

  constructor(
    private readonly feedIngestionService: FeedIngestionApplicationService,
    private readonly options: ExternalFeedPollerOptions,
  ) {
    this.adapter =
      options.adapter ??
      (options.provider === 'cricapi' ? new CricApiFeedAdapter() : new GenericJsonFeedAdapter());
    this.breaker = new CircuitBreaker(
      options.failureThreshold ?? 3,
      options.resetTimeoutMs ?? 15000,
    );
    this.staleThresholdMs = options.staleThresholdMs ?? 60000;
  }

  isStale(nowMs: number = Date.now()): boolean {
    if (this.consecutiveFailures >= 2) return true;
    if (
      this.lastEventTimestampMs !== null &&
      nowMs - this.lastEventTimestampMs > this.staleThresholdMs
    ) {
      return true;
    }
    if (this.lastSuccessfulPollAtMs === null && nowMs - this.startedAtMs > this.staleThresholdMs) {
      return true;
    }
    if (
      this.lastSuccessfulPollAtMs !== null &&
      nowMs - this.lastSuccessfulPollAtMs > this.staleThresholdMs
    ) {
      return true;
    }
    return false;
  }

  getStatus(nowMs: number = Date.now()): ExternalFeedHealthStatus {
    const circuitOpen = this.breaker.getState() === 'OPEN';
    return {
      provider: this.adapter.provider,
      configured: Boolean(this.options.feedUrl),
      healthy: this.consecutiveFailures === 0 && !circuitOpen,
      stale: this.isStale(nowMs),
      circuitOpen,
      consecutiveFailures: this.consecutiveFailures,
      lastPollAt: this.lastPollAtMs ? new Date(this.lastPollAtMs).toISOString() : null,
      lastSuccessfulPollAt: this.lastSuccessfulPollAtMs
        ? new Date(this.lastSuccessfulPollAtMs).toISOString()
        : null,
      lastEventTimestamp: this.lastEventTimestampMs
        ? new Date(this.lastEventTimestampMs).toISOString()
        : null,
      lastError: this.lastError,
      totalIngested: this.totalIngested,
      duplicatesSkipped: this.duplicatesSkipped,
      staleOrOutOfOrderSkipped: this.staleOrOutOfOrderSkipped,
    };
  }

  async pollOnce(nowMs: number = Date.now()): Promise<number> {
    this.lastPollAtMs = nowMs;
    if (!this.breaker.canExecute()) {
      this.consecutiveFailures += 1;
      this.lastError = 'External feed circuit breaker open during outage cooldown';
      return 0;
    }

    const fetchFn = this.options.fetchImpl ?? fetch;
    try {
      const reqSpec = this.adapter.buildRequest(this.options.feedUrl, this.options.apiKey);
      const res = await fetchFn(reqSpec.url, {
        method: 'GET',
        headers: reqSpec.headers,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
      });

      if (!res.ok) {
        throw new Error(`External feed returned HTTP ${res.status}`);
      }

      const raw = (await res.json()) as unknown;
      const { matchId, deliveries } = this.adapter.parsePayload(raw, this.options.matchId);

      // Sort chronologically by event timestamp + sequenceHint before ingestion so backlog bursts commit in order.
      const ordered = [...deliveries].sort((a, b) => {
        const tsDiff = Date.parse(a.sourceTimestamp) - Date.parse(b.sourceTimestamp);
        if (tsDiff !== 0) return tsDiff;
        return (a.sequenceHint ?? 0) - (b.sequenceHint ?? 0);
      });

      let applied = 0;
      for (const delivery of ordered) {
        const eventMs = Date.parse(delivery.sourceTimestamp);
        const result = await this.feedIngestionService.ingestBall({
          matchId,
          sourceEventId: delivery.sourceEventId,
          sourceTimestamp: delivery.sourceTimestamp,
          runsOffBat: delivery.runsOffBat,
          extraType: delivery.extraType,
          extras: delivery.extras,
          wicket: delivery.wicket,
          dismissalType: delivery.dismissalType,
          outBatter: delivery.outBatter,
          batsmanName: delivery.batsmanName,
          bowlerName: delivery.bowlerName,
          rejectOutOfOrder: true,
        });

        if (result.outOfOrderRejected) {
          this.staleOrOutOfOrderSkipped += 1;
        } else if (result.idempotentReplay) {
          this.duplicatesSkipped += 1;
        } else {
          applied += 1;
          this.totalIngested += 1;
        }

        if (
          !Number.isNaN(eventMs) &&
          (this.lastEventTimestampMs === null || eventMs > this.lastEventTimestampMs)
        ) {
          this.lastEventTimestampMs = eventMs;
        }
      }

      this.breaker.recordSuccess();
      this.consecutiveFailures = 0;
      this.lastError = null;
      this.lastSuccessfulPollAtMs = nowMs;
      return applied;
    } catch (err) {
      this.breaker.recordFailure();
      this.consecutiveFailures += 1;
      this.lastError = err instanceof Error ? err.message : 'External feed poll failed';
      throw err;
    }
  }
}
