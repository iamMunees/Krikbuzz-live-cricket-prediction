'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Users, Wifi, WifiOff, X } from 'lucide-react';
import { AdminScorerPanel } from '@/components/AdminScorerPanel';
import { AskMatchPanel } from '@/components/AskMatchPanel';
import { BallFeedPanel } from '@/components/BallFeedPanel';
import { ChatPanel } from '@/components/ChatPanel';
import { LeaderboardPanel } from '@/components/LeaderboardPanel';
import { MatchStrip } from '@/components/MatchStrip';
import { PlayersTablePanel } from '@/components/PlayersTablePanel';
import { PredictionPanel } from '@/components/PredictionPanel';
import { ScoreboardCard } from '@/components/ScoreboardCard';
import { useAuth } from '@/contexts/AuthContext';
import { useMatch } from '@/contexts/MatchContext';
import { useLiveMatchSocket } from '@/hooks/useLiveMatchSocket';
import { apiClient } from '@/services/apiClient';
import {
  dispatchWicketNotification,
  formatTurningPointAlert,
  formatWicketAlertMessage,
} from '@/services/notifications';
import {
  formatOfflineCachedTime,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from '@/services/offlineCache';
import type {
  BallItem,
  ChatItem,
  InningsSummary,
  LeaderboardEntry,
  MatchDetail,
  PredictionDistribution,
  ReplayBannerInfo,
} from '@/types/cricket';

interface WicketToastItem {
  seq: number;
  title: string;
  body: string;
}

export function LiveArenaDashboard() {
  const { token } = useAuth();
  const { selectedMatchId, selectedFixture, refreshMatches, updateLiveMatchSummary } = useMatch();

  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [balls, setBalls] = useState<BallItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [distribution, setDistribution] = useState<PredictionDistribution | null>(null);
  const [latestSummary, setLatestSummary] = useState<InningsSummary | null>(null);
  const [replayedInfo, setReplayedInfo] = useState<ReplayBannerInfo | null>(null);
  const [wicketToast, setWicketToast] = useState<WicketToastItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serverUnreachable, setServerUnreachable] = useState<boolean>(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [retryTickMs, setRetryTickMs] = useState<number>(() => Date.now());

  const toastRef = useRef<HTMLDivElement | null>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const toastDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastId = useId();

  const isUpcomingFixture = selectedFixture?.status === 'UPCOMING' || match?.status === 'UPCOMING';
  const initialSeq = balls.length > 0 ? balls[balls.length - 1].seq : 0;

  const refreshDistribution = useCallback(
    async (overNumber?: number) => {
      if (isUpcomingFixture) return;
      try {
        const dist = await apiClient.getPredictionDistribution(selectedMatchId, overNumber);
        setDistribution(dist);
      } catch {
        // Ignore transient distribution read failures.
      }
    },
    [selectedMatchId, isUpcomingFixture],
  );

  const loadSnapshotData = useCallback(
    async (showSkeleton: boolean) => {
      // Hydrate immediately from cached snapshot so disconnected or slow networks keep scores visible.
      const offline = loadOfflineSnapshot(selectedMatchId);
      if (offline?.match) {
        setMatch(offline.match);
        setBalls(offline.balls);
        setLeaderboard(offline.leaderboard);
        if (offline.match.inningsSummaries && offline.match.inningsSummaries.length > 0) {
          setLatestSummary(
            offline.match.inningsSummaries[offline.match.inningsSummaries.length - 1],
          );
        }
        setCachedAt(offline.cachedAt);
      } else if (showSkeleton) {
        setMatch(null);
        setBalls([]);
        setLeaderboard([]);
        setLatestSummary(null);
        setCachedAt(null);
      }

      if (showSkeleton && !offline?.match) {
        setLoading(true);
      }

      try {
        const matchData = await apiClient.getMatch(selectedMatchId);

        if (matchData.status === 'UPCOMING') {
          setMatch(matchData);
          setBalls([]);
          setLeaderboard([]);
          setChatMessages([]);
          setDistribution(null);
          setLatestSummary(null);
          setLoadError(null);
          setServerUnreachable(false);
          setIsBrowserOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
          return;
        }

        const [ballsRes, lbRes, chatRes, distRes] = await Promise.allSettled([
          apiClient.getBalls(selectedMatchId, 30),
          apiClient.getLeaderboard(selectedMatchId),
          apiClient.getChatMessages(selectedMatchId),
          apiClient.getPredictionDistribution(selectedMatchId),
        ]);

        const ballList = ballsRes.status === 'fulfilled' ? ballsRes.value : null;
        const lbList = lbRes.status === 'fulfilled' ? lbRes.value : null;

        setMatch(matchData);
        updateLiveMatchSummary(matchData);
        if (matchData.inningsSummaries && matchData.inningsSummaries.length > 0) {
          setLatestSummary(matchData.inningsSummaries[matchData.inningsSummaries.length - 1]);
        } else {
          setLatestSummary(null);
        }

        if (ballList) setBalls(ballList);
        if (lbList) setLeaderboard(lbList);
        if (chatRes.status === 'fulfilled') setChatMessages(chatRes.value);
        if (distRes.status === 'fulfilled') setDistribution(distRes.value);

        const saved = saveOfflineSnapshot(
          {
            match: matchData,
            balls: ballList ?? undefined,
            leaderboard: lbList ?? undefined,
          },
          selectedMatchId,
        );
        if (saved) setCachedAt(saved.cachedAt);
        setLoadError(null);
        setServerUnreachable(false);
        setIsBrowserOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
      } catch {
        const browserOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
        setIsBrowserOffline(browserOffline);
        setServerUnreachable(!browserOffline);

        const fallback = loadOfflineSnapshot(selectedMatchId);
        if (fallback?.match) {
          setMatch(fallback.match);
          setBalls(fallback.balls);
          setLeaderboard(fallback.leaderboard);
          if (fallback.match.inningsSummaries && fallback.match.inningsSummaries.length > 0) {
            setLatestSummary(
              fallback.match.inningsSummaries[fallback.match.inningsSummaries.length - 1],
            );
          }
          setCachedAt(fallback.cachedAt);
          setLoadError(null);
        } else {
          setLoadError(
            browserOffline
              ? 'You appear to be offline and no scorecard snapshot is cached for this match yet.'
              : 'Live server is currently unreachable and no cached scorecard snapshot exists yet.',
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [selectedMatchId, updateLiveMatchSummary],
  );

  useEffect(() => {
    setReplayedInfo(null);
    setChatMessages([]);
    setDistribution(null);
    void loadSnapshotData(true);

    const handleOnline = () => {
      setIsBrowserOffline(false);
      void loadSnapshotData(false);
      void refreshMatches();
    };
    const handleOffline = () => {
      setIsBrowserOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadSnapshotData, refreshMatches]);

  const dismissWicketToast = useCallback(() => {
    if (toastDismissTimerRef.current) {
      clearTimeout(toastDismissTimerRef.current);
      toastDismissTimerRef.current = null;
    }

    const toastEl = toastRef.current;
    const active = document.activeElement;
    const wasFocusedInsideToast = Boolean(toastEl && active && toastEl.contains(active));

    try {
      (toastEl as unknown as { hidePopover?: () => void })?.hidePopover?.();
    } catch {
      // Ignore if popover is not open or unsupported.
    }
    setWicketToast(null);

    if (wasFocusedInsideToast && priorFocusRef.current?.isConnected) {
      priorFocusRef.current.focus();
      priorFocusRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!wicketToast) return;

    const toastEl = toastRef.current;
    if (toastEl) {
      try {
        const popoverEl = toastEl as unknown as {
          matches?: (sel: string) => boolean;
          showPopover?: () => void;
        };
        if (popoverEl.showPopover && !popoverEl.matches?.(':popover-open')) {
          popoverEl.showPopover();
        }
      } catch {
        // Ignore if native Popover API is unavailable; CSS fallback displays it cleanly.
      }
    }

    if (toastDismissTimerRef.current) clearTimeout(toastDismissTimerRef.current);
    toastDismissTimerRef.current = setTimeout(() => {
      const active = document.activeElement;
      if (toastRef.current && active && toastRef.current.contains(active)) {
        return;
      }
      dismissWicketToast();
    }, 8000);

    return () => {
      if (toastDismissTimerRef.current) {
        clearTimeout(toastDismissTimerRef.current);
        toastDismissTimerRef.current = null;
      }
    };
  }, [wicketToast, dismissWicketToast]);

  const handleBall = useCallback(
    (ball: BallItem) => {
      setServerUnreachable(false);
      setLoadError(null);
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const next = [...prev, ball].slice(-50);
        const saved = saveOfflineSnapshot({ balls: next }, selectedMatchId);
        if (saved) setCachedAt(saved.cachedAt);
        return next;
      });

      setMatch((prev) => {
        if (!prev) return prev;
        const isOverEnd = ball.ball >= 6;
        const inningsChanged = ball.innings !== undefined && ball.innings !== prev.innings;

        let nextBatsman = prev.currentBatsman;
        let nextNonStriker = prev.nonStriker;

        if (!inningsChanged && ball.batsmanName) {
          if (ball.batsmanName === prev.nonStriker) {
            nextNonStriker = prev.currentBatsman;
            nextBatsman = ball.batsmanName;
          } else {
            nextBatsman = ball.batsmanName;
          }
          if (!ball.wicket && ball.runs % 2 === 1) {
            [nextBatsman, nextNonStriker] = [nextNonStriker, nextBatsman];
          }
          if (isOverEnd) {
            [nextBatsman, nextNonStriker] = [nextNonStriker, nextBatsman];
          }
        }

        const totalBallRuns = ball.runs + (ball.extras ?? 0);
        const legalDelivery = ball.isLegalDelivery !== false;
        const nextOver = legalDelivery && isOverEnd ? ball.over + 1 : ball.over;
        const nextBall = legalDelivery ? (isOverEnd ? 0 : ball.ball) : ball.ball;
        const updated: MatchDetail = {
          ...prev,
          innings: ball.innings ?? prev.innings,
          runs: ball.scoreRuns,
          wickets: ball.scoreWickets,
          overNumber: nextOver,
          ballNumber: nextBall,
          overs: `${nextOver}.${nextBall}`,
          currentBatsman: nextBatsman,
          nonStriker: nextNonStriker,
          currentBowler: ball.bowlerName ?? prev.currentBowler,
          partnershipRuns:
            ball.wicket || inningsChanged ? 0 : prev.partnershipRuns + totalBallRuns,
          partnershipBalls:
            ball.wicket || inningsChanged
              ? 0
              : prev.partnershipBalls + (legalDelivery ? 1 : 0),
          updatedAt: ball.timestamp ?? new Date().toISOString(),
        };
        const saved = saveOfflineSnapshot({ match: updated }, selectedMatchId);
        if (saved) setCachedAt(saved.cachedAt);
        updateLiveMatchSummary(updated);
        return updated;
      });

      if (ball.ball >= 6 || ball.wicket) {
        void apiClient
          .getMatch(selectedMatchId)
          .then((fresh) => {
            setMatch(fresh);
            updateLiveMatchSummary(fresh);
            const saved = saveOfflineSnapshot({ match: fresh }, selectedMatchId);
            if (saved) setCachedAt(saved.cachedAt);
          })
          .catch(() => undefined);
        void refreshDistribution();
      }

      if (ball.wicket || ball.runs >= 4) {
        setLiveAnnouncement(
          ball.wicket
            ? `Wicket! Score ${ball.scoreRuns} for ${ball.scoreWickets}`
            : `${ball.runs} runs! Score ${ball.scoreRuns} for ${ball.scoreWickets}`,
        );
      }

      if (!ball.wicket) {
        const tp = formatTurningPointAlert(ball);
        if (tp) {
          setWicketToast({ seq: ball.seq, title: tp.title, body: tp.body });
        }
      }
    },
    [refreshDistribution, selectedMatchId, updateLiveMatchSummary],
  );

  const handleCommentary = useCallback(
    (payload: { seq: number; text: string }) => {
      setBalls((prev) => {
        const next = prev.map((b) =>
          b.seq === payload.seq ? { ...b, commentary: payload.text } : b,
        );
        const saved = saveOfflineSnapshot({ balls: next }, selectedMatchId);
        if (saved) setCachedAt(saved.cachedAt);
        return next;
      });
    },
    [selectedMatchId],
  );

  const handleChat = useCallback((msg: ChatItem) => {
    setChatMessages((prev) =>
      prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-80),
    );
  }, []);

  const handleLeaderboard = useCallback(
    (top: LeaderboardEntry[]) => {
      setLeaderboard(top);
      const saved = saveOfflineSnapshot({ leaderboard: top }, selectedMatchId);
      if (saved) setCachedAt(saved.cachedAt);
    },
    [selectedMatchId],
  );

  const handleSummary = useCallback((summary: InningsSummary) => {
    setLatestSummary(summary);
  }, []);

  const handleWicketNotification = useCallback((ball: BallItem) => {
    const alert = formatWicketAlertMessage(ball);
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      priorFocusRef.current = document.activeElement;
    }
    setWicketToast({ seq: ball.seq, title: alert.title, body: alert.body });

    const nav = navigator as unknown as {
      ariaNotify?: (text: string, options?: { priority?: string }) => void;
    };
    nav.ariaNotify?.(`${alert.title} ${alert.body}`, { priority: 'high' });

    void dispatchWicketNotification(ball);
  }, []);

  const socket = useLiveMatchSocket(
    selectedMatchId,
    initialSeq,
    {
      onBall: handleBall,
      onCommentary: handleCommentary,
      onChat: handleChat,
      onLeaderboard: handleLeaderboard,
      onInningsSummary: handleSummary,
      onPredictionDistribution: (dist) => setDistribution(dist),
      onReplayComplete: (info) => setReplayedInfo(info),
      onResyncRequired: () => {
        void loadSnapshotData(false);
        void refreshMatches();
      },
      onWicketNotification: handleWicketNotification,
    },
    { enabled: !isUpcomingFixture },
  );

  useEffect(() => {
    if (socket.status === 'connected') {
      setServerUnreachable(false);
    }
  }, [socket.status]);

  useEffect(() => {
    if (!socket.nextRetryAt) return;
    setRetryTickMs(Date.now());
    const timer = setInterval(() => {
      setRetryTickMs(Date.now());
    }, 500);
    return () => clearInterval(timer);
  }, [socket.nextRetryAt]);

  const handleManualRetry = useCallback(() => {
    socket.retryNow();
    void loadSnapshotData(!match);
    void refreshMatches();
  }, [socket, loadSnapshotData, match, refreshMatches]);

  const retrySecondsLeft = socket.nextRetryAt
    ? Math.max(1, Math.ceil((socket.nextRetryAt - retryTickMs) / 1000))
    : null;

  const isDisconnectedOrRecovering =
    !isUpcomingFixture && (isBrowserOffline || serverUnreachable || socket.status === 'reconnecting' || socket.status === 'offline');

  const recoveryEstimateText = isBrowserOffline
    ? 'Network offline — live updates and WebSocket will reconnect automatically once online.'
    : retrySecondsLeft !== null
      ? `Automatic WebSocket recovery in ~${retrySecondsLeft}s (attempt #${Math.max(1, socket.attempt)}).`
      : socket.status === 'connecting'
        ? 'Attempting to establish live server & WebSocket stream...'
        : 'Server connection interrupted — retry manually or wait for automatic recovery.';

  const showingOfflineScorecard = isBrowserOffline || (socket.status === 'offline' && !isUpcomingFixture);

  const socketBadgeText = isUpcomingFixture
    ? 'Scheduled'
    : socket.status === 'connected'
      ? 'Connected'
      : socket.status === 'connecting'
        ? 'Connecting...'
        : socket.status === 'reconnecting'
          ? retrySecondsLeft !== null
            ? `Reconnecting (${retrySecondsLeft}s)`
            : 'Reconnecting...'
          : 'Offline (Cached)';

  const battingCode = match
    ? match.innings === 2
      ? (match.awayTeam?.code ?? 'TEAM 2')
      : (match.homeTeam?.code ?? 'TEAM 1')
    : (selectedFixture?.homeTeam?.code ?? 'LIVE');

  const tickerHeading = (() => {
    if (isUpcomingFixture) {
      const title = match?.shortTitle ?? selectedFixture?.shortTitle ?? 'Upcoming Match';
      const timeLabel = match?.startTimeLabel ?? (selectedFixture && 'startTimeLabel' in selectedFixture ? selectedFixture.startTimeLabel : 'Scheduled');
      return `${title} · ${timeLabel ?? 'Upcoming'}`;
    }
    if (match) {
      return `${battingCode} ${match.runs}/${match.wickets} (${match.overs} OV)`;
    }
    if (loadError) {
      return 'Server Disconnected · Recovery Pending';
    }
    return 'Syncing Live Scorecard...';
  })();

  const effectiveRoomLabel = match?.shortTitle ?? selectedFixture?.shortTitle ?? selectedMatchId;

  return (
    <>
      <h1 className="visually-hidden">LiveCricket Live Match Hub</h1>

      <div aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

      {/* Persistent Wicket Notification Popover Region */}
      <div role="region" aria-label="Wicket notifications" className="toast-region">
        {wicketToast && (
          <div
            ref={toastRef}
            id={toastId}
            popover="manual"
            className="wicket-toast"
            data-open="true"
            role="status"
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <AlertTriangle
                size={18}
                aria-hidden="true"
                color="#fca5a5"
                style={{ flexShrink: 0, marginTop: '0.15rem' }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong style={{ display: 'block', color: '#fecaca', fontSize: '0.92rem' }}>
                  {wicketToast.title}
                </strong>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                  {wicketToast.body}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: '34px', minWidth: '34px', padding: '0.25rem 0.5rem' }}
                onClick={dismissWicketToast}
                aria-label="Dismiss wicket alert"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Match Selector & Upcoming Fixtures Strip */}
      <MatchStrip />

      {/* Broadcast Match Ticker & Connection Telemetry */}
      <div className="broadcast-ticker">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span
            style={{
              width: '0.55rem',
              height: '0.55rem',
              borderRadius: '999px',
              background: isUpcomingFixture
                ? '#f59e0b'
                : socket.status === 'connected'
                  ? '#10b981'
                  : loadError
                    ? '#dc2626'
                    : '#f59e0b',
              display: 'inline-block',
            }}
            aria-hidden="true"
          />
          <strong>{tickerHeading}</strong>
          {match && match.status === 'LIVE' && match.innings === 2 && (
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              · Target {match.innings1Runs + 1} · Needs{' '}
              {Math.max(0, match.innings1Runs + 1 - match.runs)} in{' '}
              {Math.max(0, match.maxOvers * 6 - (match.overNumber * 6 + match.ballNumber))} balls
            </span>
          )}
          {cachedAt && isDisconnectedOrRecovering && match && (
            <span className="badge badge-warn">
              Cached {formatOfflineCachedTime(cachedAt)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span className="badge">
            <Users size={13} aria-hidden="true" />
            <span>{match?.onlineFans ?? 0} Fans Online</span>
          </span>
          <span
            className={
              isUpcomingFixture
                ? 'badge'
                : socket.status === 'connected'
                  ? 'badge badge-live'
                  : socket.status === 'offline'
                    ? 'badge badge-danger'
                    : 'badge badge-warn'
            }
          >
            <Wifi size={13} aria-hidden="true" />
            <span>WebSocket: {socketBadgeText}</span>
          </span>
        </div>
      </div>

      {/* Recovery & Cached Snapshot Status Banners */}
      {isDisconnectedOrRecovering && match && (
        <div className="status-banner status-banner-warn" role="status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <WifiOff size={15} aria-hidden="true" />
            <span>
              <strong>
                {isBrowserOffline
                  ? 'Offline Read-Only Snapshot:'
                  : 'Disconnected — Read-Only Cached Scorecard:'}
              </strong>{' '}
              {cachedAt ? `Saved at ${formatOfflineCachedTime(cachedAt)}. ` : ''}
              {recoveryEstimateText}
            </span>
          </span>
          <button type="button" className="btn btn-secondary" onClick={handleManualRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry Now</span>
          </button>
        </div>
      )}

      {loadError && !match && (
        <div className="status-banner status-banner-error" role="alert">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
            <strong>{loadError}</strong>
            <span style={{ fontSize: '0.82rem' }}>{recoveryEstimateText}</span>
          </div>
          <button type="button" className="btn btn-secondary" onClick={handleManualRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry Connection</span>
          </button>
        </div>
      )}

      {replayedInfo && (
        <div
          className="status-banner status-banner-warn"
          role="status"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setReplayedInfo(null);
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>
              Reconnected: {replayedInfo.count} missed ball(s) successfully replayed (Seq #
              {replayedInfo.fromSeq}–#{replayedInfo.toSeq}) · WebSocket re-synced
            </span>
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: '32px', padding: '0.2rem 0.5rem' }}
            aria-label="Dismiss replay notification"
            onClick={() => setReplayedInfo(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Mobile-First DOM Order: Score -> Ball Feed -> Prediction -> Chat
          Responsive Grid: 1-col (<800px) -> 2-col tablet (800-1119px) -> 3-col desktop (>=1120px) */}
      <div className="broadcast-grid">
        <div className="broadcast-col arena-center">
          <ScoreboardCard
            match={match}
            balls={balls}
            loading={loading}
            socketStatus={showingOfflineScorecard ? 'offline' : socket.status}
            cachedAt={cachedAt}
            recoveryLabel={recoveryEstimateText}
            onRetry={handleManualRetry}
          />
          <BallFeedPanel
            balls={balls}
            loading={loading}
            latestSummary={latestSummary}
            disconnectedError={loadError}
            isUpcoming={isUpcomingFixture}
            onRetry={handleManualRetry}
          />
          <PlayersTablePanel match={match} loading={loading} />
        </div>

        <aside
          className="broadcast-col arena-left"
          aria-label="Over predictions, standings, and AI Q&A"
        >
          <PredictionPanel
            match={match}
            distribution={distribution}
            token={token}
            isOffline={isDisconnectedOrRecovering}
            onPredicted={() => void refreshDistribution()}
          />
          <LeaderboardPanel
            entries={leaderboard}
            loading={loading}
            onRetry={handleManualRetry}
          />
          <AskMatchPanel matchId={selectedMatchId} isUpcoming={isUpcomingFixture} />
        </aside>

        <aside
          className="broadcast-col arena-right"
          aria-label="Fan chat and scorer controls"
        >
          <ChatPanel
            matchId={selectedMatchId}
            roomLabel={effectiveRoomLabel}
            messages={chatMessages}
            loading={loading}
            token={token}
          />
          <AdminScorerPanel matchId={selectedMatchId} isUpcoming={isUpcomingFixture} />
        </aside>
      </div>
    </>
  );
}
