'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallItem,
  ChatItem,
  InningsSummary,
  LeaderboardEntry,
  PredictionDistribution,
  ReplayBannerInfo,
  SocketConnectionState,
} from '@/types/cricket';

const WS_BASE = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:5000/ws';

export interface LiveSocketCallbacks {
  onBall: (ball: BallItem) => void;
  onCommentary: (payload: { seq: number; text: string }) => void;
  onChat: (msg: ChatItem) => void;
  onLeaderboard: (top: LeaderboardEntry[]) => void;
  onInningsSummary: (summary: InningsSummary) => void;
  onPredictionDistribution?: (dist: PredictionDistribution) => void;
  onReplayComplete?: (info: ReplayBannerInfo) => void;
  onResyncRequired?: (info: { reason?: string; sinceSeq?: number; latestSeq?: number }) => void;
  onWicketNotification?: (ball: BallItem) => void;
}

export interface LiveMatchSocketHandle {
  status: SocketConnectionState;
  attempt: number;
  nextRetryAt: number | null;
  retryNow: () => void;
}

/**
 * Connects to /ws with sequence tracking, replay burst tracking, heartbeat, exponential backoff, and manual retry.
 */
export function useLiveMatchSocket(
  matchId: string,
  initialSeq: number,
  callbacks: LiveSocketCallbacks,
  options?: { enabled?: boolean },
): LiveMatchSocketHandle {
  const enabled = options?.enabled ?? true;
  const [status, setStatus] = useState<SocketConnectionState>(enabled ? 'connecting' : 'offline');
  const [attempt, setAttempt] = useState<number>(0);
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null);
  const [manualTrigger, setManualTrigger] = useState<number>(0);

  const lastSeqRef = useRef<number>(initialSeq);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    lastSeqRef.current = initialSeq;
  }, [matchId]);

  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
    }
  }, [initialSeq]);

  const retryNow = useCallback(() => {
    setAttempt(0);
    setNextRetryAt(null);
    setManualTrigger((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStatus('offline');
      setAttempt(0);
      setNextRetryAt(null);
      return;
    }

    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let replayFlushTimer: ReturnType<typeof setTimeout> | null = null;
    let attemptCount = 0;

    const connect = () => {
      if (!active) return;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        setNextRetryAt(null);
        return;
      }

      const isReconnect = attemptCount > 0 && lastSeqRef.current > 0;
      const replayBatch: number[] = [];

      setStatus(attemptCount === 0 ? 'connecting' : 'reconnecting');
      setNextRetryAt(null);
      const sinceQuery = lastSeqRef.current > 0 ? `&since=${lastSeqRef.current}` : '';
      ws = new WebSocket(`${WS_BASE}?matchId=${encodeURIComponent(matchId)}${sinceQuery}`);

      ws.onopen = () => {
        if (!active) return;
        const wasReconnect = isReconnect;
        attemptCount = 0;
        setAttempt(0);
        setNextRetryAt(null);
        setStatus('connected');

        if (wasReconnect) {
          replayFlushTimer = setTimeout(() => {
            replayFlushTimer = null;
            if (replayBatch.length > 0 && callbacksRef.current.onReplayComplete) {
              callbacksRef.current.onReplayComplete({
                count: replayBatch.length,
                fromSeq: replayBatch[0],
                toSeq: replayBatch[replayBatch.length - 1],
              });
            }
          }, 450);
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          if (msg.type === 'ping') {
            ws?.send(JSON.stringify({ type: 'pong' }));
            return;
          }

          if (msg.type === 'resync_required') {
            callbacksRef.current.onResyncRequired?.({
              reason: typeof msg.reason === 'string' ? msg.reason : undefined,
              sinceSeq: typeof msg.sinceSeq === 'number' ? msg.sinceSeq : undefined,
              latestSeq: typeof msg.latestSeq === 'number' ? msg.latestSeq : undefined,
            });
            return;
          }

          if (msg.type === 'ball') {
            const seq = Number(msg.seq);
            if (seq <= lastSeqRef.current) return;
            lastSeqRef.current = seq;
            const inReplayFlushWindow = Boolean(isReconnect && replayFlushTimer);
            if (inReplayFlushWindow) {
              replayBatch.push(seq);
            }

            const score = (msg.score ?? {}) as { runs?: number; wickets?: number };
            const ball: BallItem = {
              seq,
              matchCycle: typeof msg.matchCycle === 'number' ? msg.matchCycle : undefined,
              runs: Number(msg.runs ?? 0),
              extras: typeof msg.extras === 'number' ? msg.extras : undefined,
              extraType: typeof msg.extraType === 'string' ? msg.extraType : undefined,
              isLegalDelivery:
                typeof msg.isLegalDelivery === 'boolean' ? msg.isLegalDelivery : undefined,
              wicket: Boolean(msg.wicket),
              dismissalType: typeof msg.dismissalType === 'string' ? msg.dismissalType : null,
              over: Number(msg.over ?? 0),
              ball: Number(msg.ball ?? 0),
              innings: typeof msg.innings === 'number' ? msg.innings : undefined,
              batsmanName: typeof msg.batsmanName === 'string' ? msg.batsmanName : null,
              bowlerName: typeof msg.bowlerName === 'string' ? msg.bowlerName : null,
              scoreRuns: Number(score.runs ?? 0),
              scoreWickets: Number(score.wickets ?? 0),
              timestamp: typeof msg.timestamp === 'string' ? msg.timestamp : undefined,
            };
            callbacksRef.current.onBall(ball);
            // Notify live wicket deliveries immediately; skip bulk reconnect backlog spam.
            if (ball.wicket && !inReplayFlushWindow && callbacksRef.current.onWicketNotification) {
              callbacksRef.current.onWicketNotification(ball);
            }
            return;
          }

          if (msg.type === 'commentary') {
            callbacksRef.current.onCommentary({
              seq: Number(msg.seq),
              text: String(msg.text ?? ''),
            });
            return;
          }

          if (msg.type === 'chat') {
            callbacksRef.current.onChat({
              id: String(msg.id ?? `${Date.now()}`),
              user: String(msg.user ?? 'Fan'),
              text: String(msg.text ?? ''),
              createdAt: String(msg.createdAt ?? new Date().toISOString()),
            });
            return;
          }

          if (msg.type === 'leaderboard' && Array.isArray(msg.top)) {
            const ranked = msg.top.map((item: Record<string, unknown>, idx: number) => ({
              rank: idx + 1,
              userId: String(item.userId ?? ''),
              userName: String(item.userName ?? 'Fan'),
              totalPoints: Number(item.totalPoints ?? 0),
              correctPredictions: Number(item.correctPredictions ?? 0),
            }));
            callbacksRef.current.onLeaderboard(ranked);
            return;
          }

          if (msg.type === 'inningsSummary') {
            callbacksRef.current.onInningsSummary({
              innings: Number(msg.innings ?? 1),
              highlights: Array.isArray(msg.highlights) ? msg.highlights.map(String) : [],
              summaryText: String(msg.summaryText ?? ''),
            });
            return;
          }

          if (msg.type === 'predictionDistribution' && callbacksRef.current.onPredictionDistribution) {
            callbacksRef.current.onPredictionDistribution({
              overNumber: Number(msg.overNumber ?? 0),
              total: Number(msg.total ?? 0),
              counts: (msg.counts as PredictionDistribution['counts']) ?? {
                '0-5': 0,
                '6-10': 0,
                '11+': 0,
              },
              percentages: (msg.percentages as PredictionDistribution['percentages']) ?? {
                '0-5': 0,
                '6-10': 0,
                '11+': 0,
              },
            });
          }
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onclose = () => {
        if (!active) return;
        const delayMs = Math.min(1000 * 2 ** attemptCount, 8000);
        attemptCount += 1;
        setAttempt(attemptCount);

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('offline');
          setNextRetryAt(null);
          return;
        }

        setStatus('reconnecting');
        setNextRetryAt(Date.now() + delayMs);
        reconnectTimer = setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (active) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        attemptCount = 0;
        setAttempt(0);
        setNextRetryAt(null);
        connect();
      }
    };
    const handleOffline = () => {
      if (active) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        setStatus('offline');
        setNextRetryAt(null);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (replayFlushTimer) clearTimeout(replayFlushTimer);
      ws?.close();
    };
  }, [matchId, enabled, manualTrigger]);

  return { status, attempt, nextRetryAt, retryNow };
}
