'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  FastForward,
  Globe,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useMatch } from '@/contexts/MatchContext';
import { apiClient } from '@/services/apiClient';
import {
  LANGUAGE_OPTIONS,
  PERSONALITY_OPTIONS,
  STYLE_OPTIONS,
  VOICE_PROFILE_OPTIONS,
  VOICE_SPEED_OPTIONS,
  getLanguageBcp47,
  isImportantClientEvent,
  loadVoicePrefs,
  pickBestBrowserVoice,
  saveVoicePrefs,
  type VoiceCommentaryPrefs,
} from '@/services/voiceCommentaryClient';
import type {
  BallItem,
  CommentaryCacheStats,
  CommentaryPersonality,
  CommentaryStyle,
  InningsSummary,
  TranslatedCommentaryItem,
  VoiceProfileId,
} from '@/types/cricket';

interface BallFeedPanelProps {
  balls: BallItem[];
  latestSummary: InningsSummary | null;
  loading?: boolean;
  disconnectedError?: string | null;
  isUpcoming?: boolean;
  onRetry?: () => void;
}

type FeedTab = 'timeline' | 'events' | 'replay';

interface TimelineMilestone {
  id: string;
  seq: number;
  overBall: string;
  badge: string;
  title: string;
  detail: string;
  tone: 'positive' | 'warning' | 'danger' | 'info';
}

function getOutcomeBadge(ball: BallItem): { text: string; className: string } {
  if (ball.wicket) {
    return {
      text: ball.dismissalType === 'RUN_OUT' ? 'RUN OUT' : 'WICKET',
      className: 'badge badge-danger',
    };
  }
  if (ball.extraType === 'WIDE') {
    return { text: ball.runs > 1 ? `WIDE +${ball.runs - 1}` : 'WIDE', className: 'badge badge-warn' };
  }
  if (ball.extraType === 'NO_BALL') {
    return { text: ball.runs > 1 ? `NO BALL +${ball.runs - 1}` : 'NO BALL', className: 'badge badge-warn' };
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    return { text: `${ball.runs} ${ball.extraType === 'BYE' ? 'BYE' : 'LB'}`, className: 'badge' };
  }
  if (ball.runs === 6) return { text: 'SIX!', className: 'badge badge-six' };
  if (ball.runs === 4) return { text: 'FOUR', className: 'badge badge-live' };
  if (ball.runs === 0) return { text: 'DOT BALL', className: 'badge' };
  return { text: `${ball.runs} RUN${ball.runs > 1 ? 'S' : ''}`, className: 'badge' };
}

function buildSmartFallbackCommentary(ball: BallItem): string {
  const overLabel = `${ball.over}.${ball.ball}`;
  const batter = ball.batsmanName ?? 'Batter';
  const bowler = ball.bowlerName ?? 'Bowler';
  if (ball.wicket) {
    return `${overLabel} WICKET! ${bowler} strikes — ${batter} walks back (${ball.scoreRuns}/${ball.scoreWickets}).`;
  }
  if (ball.runs === 6) {
    return `${overLabel} HUGE SIX! ${batter} launches ${bowler} cleanly over the ropes.`;
  }
  if (ball.runs === 4) {
    return `${overLabel} Crisp FOUR! ${batter} finds the boundary gap off ${bowler}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel} Good length from ${bowler}, dot ball.`;
  }
  return `${overLabel} ${batter} turns ${bowler} away for ${ball.runs} run${ball.runs > 1 ? 's' : ''}.`;
}

function deriveClientMatchEvents(ballsAsc: BallItem[]): TimelineMilestone[] {
  const events: TimelineMilestone[] = [];
  let pRuns = 0;
  let passed50 = false;
  let consecutiveWickets = 0;
  const batterRuns = new Map<string, number>();
  const batterFifties = new Set<string>();
  const overRunsMap = new Map<number, { runs: number; lastBall: BallItem }>();

  for (const b of ballsAsc) {
    const overBall = `${b.over}.${b.ball}`;
    if (b.wicket) {
      consecutiveWickets += 1;
      events.push({
        id: `ev-wkt-${b.seq}`,
        seq: b.seq,
        overBall,
        badge: 'WICKET',
        title: `Wicket! ${b.batsmanName ?? 'Batter'} dismissed`,
        detail: `${b.bowlerName ?? 'Bowler'} reduces score to ${b.scoreRuns}/${b.scoreWickets}.`,
        tone: 'danger',
      });
      if (consecutiveWickets === 2) {
        events.push({
          id: `ev-htb-${b.seq}`,
          seq: b.seq,
          overBall,
          badge: 'HAT-TRICK BALL',
          title: `Hat-trick ball for ${b.bowlerName ?? 'Bowler'}`,
          detail: 'Two wickets in two balls puts immense pressure on the batting side.',
          tone: 'warning',
        });
      }
      pRuns = 0;
      passed50 = false;
    } else {
      consecutiveWickets = 0;
      pRuns += b.runs;
      if (pRuns >= 50 && !passed50) {
        passed50 = true;
        events.push({
          id: `ev-p50-${b.seq}`,
          seq: b.seq,
          overBall,
          badge: '50 PARTNERSHIP',
          title: `50 Partnership (${pRuns} runs)`,
          detail: 'Key stand anchors the innings momentum.',
          tone: 'positive',
        });
      }
      if (b.batsmanName) {
        const nextScore = (batterRuns.get(b.batsmanName) ?? 0) + b.runs;
        batterRuns.set(b.batsmanName, nextScore);
        if (nextScore >= 50 && !batterFifties.has(b.batsmanName)) {
          batterFifties.add(b.batsmanName);
          events.push({
            id: `ev-50-${b.batsmanName}-${b.seq}`,
            seq: b.seq,
            overBall,
            badge: 'FIFTY',
            title: `${b.batsmanName} Fifty (${nextScore})`,
            detail: `Half-century reached at ${overBall} overs.`,
            tone: 'positive',
          });
        }
      }
    }

    const overEntry = overRunsMap.get(b.over) ?? { runs: 0, lastBall: b };
    overRunsMap.set(b.over, { runs: overEntry.runs + b.runs, lastBall: b });
  }

  for (const [ov, entry] of overRunsMap.entries()) {
    if (entry.runs >= 16) {
      events.push({
        id: `ev-big-${ov}`,
        seq: entry.lastBall.seq,
        overBall: `${entry.lastBall.over}.${entry.lastBall.ball}`,
        badge: 'BIG OVER',
        title: `${entry.runs} runs in Over ${ov + 1}`,
        detail: 'Explosive over shifts run rate momentum.',
        tone: 'info',
      });
    }
  }

  return events.sort((a, b) => b.seq - a.seq);
}

const DEFAULT_PREFS: VoiceCommentaryPrefs = {
  lang: 'en',
  autoDetected: false,
  style: 'classic',
  personality: 'classic-analyst',
  voice: 'male',
  speed: 1,
  keyEventsOnly: true,
  muted: true,
};

export function BallFeedPanel({
  balls,
  latestSummary,
  loading = false,
  disconnectedError = null,
  isUpcoming = false,
  onRetry,
}: BallFeedPanelProps) {
  const { selectedMatchId } = useMatch();
  const [activeTab, setActiveTab] = useState<FeedTab>('timeline');
  const [summaryExpanded, setSummaryExpanded] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [ttsSupported, setTtsSupported] = useState<boolean>(false);
  const [voicePrefs, setVoicePrefs] = useState<VoiceCommentaryPrefs>(DEFAULT_PREFS);
  const [translatedMap, setTranslatedMap] = useState<Record<number, TranslatedCommentaryItem>>({});
  const [cacheStats, setCacheStats] = useState<CommentaryCacheStats | null>(null);
  const [lastAudioCacheStatus, setLastAudioCacheStatus] = useState<'HIT' | 'MISS' | null>(null);
  const [playingSeq, setPlayingSeq] = useState<number | null>(null);

  // Match Replay (#3) state
  const [replayBalls, setReplayBalls] = useState<BallItem[]>([]);
  const [replayLoading, setReplayLoading] = useState<boolean>(false);
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [replayPlaying, setReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 5>(1);

  const lastSpokenSeqRef = useRef<number>(0);
  const summaryHeadingId = useId();
  const summaryContentId = useId();

  // Client-only hydration of speech support + auto language detection & saved prefs.
  useEffect(() => {
    setTtsSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    const loaded = loadVoicePrefs();
    setVoicePrefs(loaded);
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore SpeechSynthesis cleanup failures.
        }
      }
    };
  }, []);

  const updatePrefs = useCallback((patch: Partial<VoiceCommentaryPrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  }, []);

  const orderedDesc = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq), [balls]);
  const orderedAsc = useMemo(() => [...balls].sort((a, b) => a.seq - b.seq), [balls]);
  const latestSeq = orderedDesc[0]?.seq ?? 0;

  // Fetch single-base translated commentary whenever match, language, style, personality, or newest ball changes.
  useEffect(() => {
    if (isUpcoming || orderedDesc.length === 0) return;
    let cancelled = false;
    void apiClient
      .getTranslatedCommentary(selectedMatchId, {
        lang: voicePrefs.lang,
        style: voicePrefs.style,
        personality: voicePrefs.personality,
        limit: 14,
      })
      .then((res) => {
        if (cancelled) return;
        const nextMap: Record<number, TranslatedCommentaryItem> = {};
        for (const item of res.items) {
          nextMap[item.seq] = item;
        }
        setTranslatedMap(nextMap);
        setCacheStats(res.cacheStats);
      })
      .catch(() => {
        // Keep displaying base English text cleanly if translation fetch fails.
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMatchId, latestSeq, voicePrefs.lang, voicePrefs.style, voicePrefs.personality, isUpcoming, orderedDesc.length]);

  const speakBallViaCache = useCallback(
    async (ball: BallItem, forceSpeak = false) => {
      if (!ttsSupported) return;
      if (!forceSpeak && voicePrefs.muted) return;

      const knownItem = translatedMap[ball.seq];
      const shouldSpeakEvent =
        forceSpeak ||
        !voicePrefs.keyEventsOnly ||
        (knownItem ? knownItem.shouldSpeak : isImportantClientEvent(ball));

      if (!shouldSpeakEvent) return;

      setPlayingSeq(ball.seq);
      try {
        const audioRes = await apiClient.getBallAudio(selectedMatchId, ball.seq, {
          lang: voicePrefs.lang,
          style: voicePrefs.style,
          personality: voicePrefs.personality,
          voice: voicePrefs.voice,
        });
        setLastAudioCacheStatus(audioRes.cacheHit ? 'HIT' : 'MISS');

        const { audio } = audioRes;
        if (!forceSpeak && voicePrefs.keyEventsOnly && !audio.shouldSpeak) {
          setPlayingSeq(null);
          return;
        }

        const utterance = new SpeechSynthesisUtterance(audio.text);
        utterance.lang = audio.bcp47;
        utterance.pitch = audio.pitch;
        utterance.rate = Math.max(0.6, Math.min(2.0, Number((voicePrefs.speed * audio.rateBias).toFixed(2))));

        const availableVoices = window.speechSynthesis.getVoices();
        const chosen = pickBestBrowserVoice(availableVoices, audio.bcp47, voicePrefs.voice);
        if (chosen) utterance.voice = chosen;

        utterance.onend = () => setPlayingSeq(null);
        utterance.onerror = () => setPlayingSeq(null);

        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        // Graceful fallback to local commentary line if audio cache fetch fails.
        const fallbackText =
          knownItem?.text || ball.commentary?.trim() || buildSmartFallbackCommentary(ball);
        try {
          const utterance = new SpeechSynthesisUtterance(fallbackText);
          utterance.lang = getLanguageBcp47(voicePrefs.lang);
          utterance.rate = voicePrefs.speed;
          utterance.onend = () => setPlayingSeq(null);
          utterance.onerror = () => setPlayingSeq(null);
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        } catch {
          setPlayingSeq(null);
        }
      }
    },
    [
      ttsSupported,
      selectedMatchId,
      voicePrefs.muted,
      voicePrefs.keyEventsOnly,
      voicePrefs.lang,
      voicePrefs.style,
      voicePrefs.personality,
      voicePrefs.voice,
      voicePrefs.speed,
      translatedMap,
    ],
  );

  // Speak only newly arriving live balls (and only key events when keyEventsOnly is enabled).
  useEffect(() => {
    if (voicePrefs.muted || !ttsSupported || orderedDesc.length === 0) {
      if (orderedDesc[0]?.seq) {
        lastSpokenSeqRef.current = orderedDesc[0].seq;
      }
      return;
    }

    const newest = orderedDesc[0];
    if (!newest || newest.seq <= lastSpokenSeqRef.current) return;
    lastSpokenSeqRef.current = newest.seq;
    void speakBallViaCache(newest, false);
  }, [voicePrefs.muted, ttsSupported, orderedDesc, speakBallViaCache]);

  const toggleMuteMode = () => {
    const nextMuted = !voicePrefs.muted;
    updatePrefs({ muted: nextMuted });
    if (!nextMuted) {
      lastSpokenSeqRef.current = latestSeq;
      const latestImportant =
        orderedDesc.find((b) => (translatedMap[b.seq]?.shouldSpeak ?? isImportantClientEvent(b))) ??
        orderedDesc[0];
      if (latestImportant) {
        void speakBallViaCache(latestImportant, true);
      }
    } else if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel failure.
      }
      setPlayingSeq(null);
    }
  };

  // Load full chronological cycle balls when opening Match Replay tab (#3).
  const loadReplayTimeline = useCallback(async () => {
    setReplayLoading(true);
    try {
      const fullCycle = await apiClient.getBalls(selectedMatchId, 240, {
        cycle: 'current',
        order: 'asc',
      });
      const source = fullCycle.length > 0 ? fullCycle : orderedAsc;
      setReplayBalls(source);
      setReplayIndex(0);
    } catch {
      setReplayBalls(orderedAsc);
      setReplayIndex(0);
    } finally {
      setReplayLoading(false);
    }
  }, [selectedMatchId, orderedAsc]);

  useEffect(() => {
    if (activeTab === 'replay') {
      void loadReplayTimeline();
    } else {
      setReplayPlaying(false);
    }
  }, [activeTab, loadReplayTimeline]);

  useEffect(() => {
    if (!replayPlaying || replayBalls.length === 0) return;
    if (replayIndex >= replayBalls.length - 1) {
      setReplayPlaying(false);
      return;
    }
    const intervalMs = Math.round(1400 / replaySpeed);
    const timer = setTimeout(() => {
      setReplayIndex((idx) => Math.min(idx + 1, replayBalls.length - 1));
    }, intervalMs);
    return () => clearTimeout(timer);
  }, [replayPlaying, replayIndex, replayBalls.length, replaySpeed]);

  const milestones = useMemo(() => deriveClientMatchEvents(orderedAsc), [orderedAsc]);
  const activeReplayBall = replayBalls[replayIndex] ?? null;

  return (
    <>
      <section className="card" aria-labelledby="feed-heading">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 id="feed-heading" className="card-title">
            <Activity size={16} aria-hidden="true" color="var(--text-info)" />
            <span>Smart Ball Feed</span>
          </h2>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={!voicePrefs.muted ? 'btn btn-secondary badge-live' : 'btn btn-secondary'}
              style={{ minHeight: '34px', padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}
              onClick={toggleMuteMode}
              aria-pressed={!voicePrefs.muted}
              aria-label={!voicePrefs.muted ? 'Mute AI voice commentary' : 'Enable AI voice commentary'}
            >
              {!voicePrefs.muted ? (
                <Volume2 size={14} aria-hidden="true" />
              ) : (
                <VolumeX size={14} aria-hidden="true" />
              )}
              <Mic size={13} aria-hidden="true" />
              <span>{!voicePrefs.muted ? 'Voice ON' : 'Voice OFF'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: '34px', padding: '0.2rem 0.55rem', fontSize: '0.76rem' }}
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-expanded={settingsOpen}
              aria-label="Open language and voice commentary settings"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>{LANGUAGE_OPTIONS.find((l) => l.code === voicePrefs.lang)?.nativeLabel ?? 'EN'}</span>
            </button>
            <span className="badge">seq #{latestSeq}</span>
          </div>
        </div>

        {/* Multi-Language Pills Strip (always quick-access) */}
        <div className="voice-lang-bar" aria-label="Commentary language selector">
          <span className="voice-lang-label">
            <Globe size={13} aria-hidden="true" />
            <span>Language</span>
          </span>
          <div className="voice-lang-pills" role="group" aria-label="Choose commentary language">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = voicePrefs.lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  className={active ? 'lang-pill lang-pill-active' : 'lang-pill'}
                  aria-pressed={active}
                  onClick={() => updatePrefs({ lang: opt.code, autoDetected: false })}
                >
                  {opt.nativeLabel}
                  {active ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
          {voicePrefs.autoDetected && (
            <span className="badge badge-live" style={{ fontSize: '0.68rem' }}>
              Auto-Detected
            </span>
          )}
        </div>

        {/* Collapsible Voice, Style, Personality & Speed Settings */}
        {settingsOpen && (
          <div className="voice-settings-drawer" aria-label="AI Voice Commentary Settings">
            <div className="voice-controls-grid">
              <label className="voice-field">
                <span>Style</span>
                <select
                  className="field-input"
                  value={voicePrefs.style}
                  onChange={(e) => updatePrefs({ style: e.target.value as CommentaryStyle })}
                >
                  {STYLE_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="voice-field">
                <span>Personality (Generic)</span>
                <select
                  className="field-input"
                  value={voicePrefs.personality}
                  onChange={(e) => {
                    const nextPersonality = e.target.value as CommentaryPersonality;
                    const meta = PERSONALITY_OPTIONS.find((p) => p.id === nextPersonality);
                    updatePrefs({
                      personality: nextPersonality,
                      ...(meta ? { style: meta.defaultStyle } : {}),
                    });
                  }}
                >
                  {PERSONALITY_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="voice-field">
                <span>Voice Profile</span>
                <select
                  className="field-input"
                  value={voicePrefs.voice}
                  onChange={(e) => updatePrefs({ voice: e.target.value as VoiceProfileId })}
                >
                  {VOICE_PROFILE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="voice-field">
                <span>Speed</span>
                <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                  {VOICE_SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      className={voicePrefs.speed === spd ? 'lang-pill lang-pill-active' : 'lang-pill'}
                      aria-pressed={voicePrefs.speed === spd}
                      onClick={() => updatePrefs({ speed: spd })}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="voice-settings-footer">
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={voicePrefs.keyEventsOnly}
                  onChange={(e) => updatePrefs({ keyEventsOnly: e.target.checked })}
                />
                <span>Speak key events only (4, 6, W, 50s, Hat-trick, Last Over, Win)</span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                {lastAudioCacheStatus && (
                  <span className={lastAudioCacheStatus === 'HIT' ? 'badge badge-live' : 'badge'}>
                    Audio Cache: {lastAudioCacheStatus}
                  </span>
                )}
                {cacheStats && (
                  <span className="field-hint" style={{ fontSize: '0.73rem' }}>
                    Translations: {cacheStats.translationEntries} cached · {cacheStats.translationHits} hits
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Accessible Single-Row Underline Tab Navigation */}
        <div className="panel-tabs" role="tablist" aria-label="Ball feed views">
          <button
            type="button"
            role="tab"
            className="panel-tab-btn"
            aria-selected={activeTab === 'timeline'}
            onClick={() => setActiveTab('timeline')}
          >
            Smart Timeline
          </button>
          <button
            type="button"
            role="tab"
            className="panel-tab-btn"
            aria-selected={activeTab === 'events'}
            onClick={() => setActiveTab('events')}
          >
            Match Events ({milestones.length})
          </button>
          <button
            type="button"
            role="tab"
            className="panel-tab-btn"
            aria-selected={activeTab === 'replay'}
            onClick={() => setActiveTab('replay')}
          >
            Replay Match
          </button>
        </div>

        {/* Tab 1: Smart Timeline (#2) + Multi-Language Translated Commentary */}
        {activeTab === 'timeline' && (
          <>
            {loading && orderedDesc.length === 0 ? (
              <div className="feed-skeleton" aria-busy="true">
                {[1, 2, 3].map((slot) => (
                  <div key={slot} className="ball-item skeleton" style={{ minHeight: '4.5rem' }} />
                ))}
              </div>
            ) : orderedDesc.length === 0 ? (
              <div className="empty-state">
                <p style={{ margin: '0 0 0.6rem' }}>
                  {isUpcoming
                    ? 'Fixture is upcoming. Live ball-by-ball timeline opens once play starts.'
                    : disconnectedError ?? 'Waiting for first ball from the live server...'}
                </p>
                {onRetry && !isUpcoming && (
                  <button type="button" className="btn btn-secondary" onClick={onRetry}>
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Sync Feed</span>
                  </button>
                )}
              </div>
            ) : (
              <ol className="ball-list smart-ball-list" aria-label="Ball-by-ball smart timeline">
                {orderedDesc.slice(0, 14).map((ball) => {
                  const outcome = getOutcomeBadge(ball);
                  const translated = translatedMap[ball.seq];
                  const commentaryText =
                    translated?.text || ball.commentary?.trim() || buildSmartFallbackCommentary(ball);
                  const isVoiceEvent = translated ? translated.shouldSpeak : isImportantClientEvent(ball);
                  const isPlayingNow = playingSeq === ball.seq;
                  return (
                    <li
                      key={ball.seq}
                      className={ball.wicket ? 'ball-item ball-item-wicket' : 'ball-item'}
                    >
                      <div className="ball-header">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span className="ball-over-pill">
                            {ball.over}.{ball.ball}
                          </span>
                          <span className={outcome.className}>{outcome.text}</span>
                          {translated?.eventTag && isVoiceEvent && (
                            <span className="badge badge-warn" style={{ fontSize: '0.66rem' }}>
                              Broadcast Cue
                            </span>
                          )}
                        </span>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className={isPlayingNow ? 'event-speak-pill active' : 'event-speak-pill'}
                            onClick={() => void speakBallViaCache(ball, true)}
                            aria-label={`Play commentary audio for ball ${ball.over}.${ball.ball}`}
                            title="Play cached voice commentary"
                          >
                            <Volume2 size={12} aria-hidden="true" />
                            <span>{isPlayingNow ? 'Playing' : 'Listen'}</span>
                          </button>
                          <span className="ball-score-pill">
                            {ball.scoreRuns}/{ball.scoreWickets}
                          </span>
                        </div>
                      </div>

                      <div className="ball-actors-row">
                        <span>
                          <strong>{ball.batsmanName ?? 'Batter'}</strong> vs{' '}
                          {ball.bowlerName ?? 'Bowler'}
                        </span>
                      </div>

                      <div className="ai-commentary-box">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.35rem',
                            fontWeight: 700,
                            color: 'var(--text-info)',
                            marginBottom: '0.2rem',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <Zap size={13} aria-hidden="true" />
                            <span>
                              {LANGUAGE_OPTIONS.find((l) => l.code === voicePrefs.lang)?.label ?? 'English'}{' '}
                              · {STYLE_OPTIONS.find((s) => s.id === voicePrefs.style)?.label ?? 'Classic'}
                            </span>
                          </span>
                          {translated && translated.translatedBy === 'cache' && (
                            <span className="field-hint" style={{ fontSize: '0.66rem' }}>
                              cached
                            </span>
                          )}
                        </div>
                        <p style={{ margin: 0 }}>{commentaryText}</p>
                        {voicePrefs.lang !== 'en' && translated?.englishBase && (
                          <p className="field-hint" style={{ margin: '0.25rem 0 0', fontSize: '0.73rem' }}>
                            EN: {translated.englishBase}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        )}

        {/* Tab 2: Match Events (#8) */}
        {activeTab === 'events' && (
          <div className="match-events-panel" aria-label="Key match events and turning points">
            {milestones.length === 0 ? (
              <div className="empty-state">
                Milestones (50 Partnerships, Fifties, Wickets, Hat-trick Balls, Big Overs) appear here automatically.
              </div>
            ) : (
              <ol className="ball-list">
                {milestones.map((ev) => (
                  <li key={ev.id} className="ball-item">
                    <div className="ball-header">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span className="ball-over-pill">{ev.overBall}</span>
                        <span
                          className={
                            ev.tone === 'danger'
                              ? 'badge badge-danger'
                              : ev.tone === 'warning'
                                ? 'badge badge-warn'
                                : ev.tone === 'positive'
                                  ? 'badge badge-live'
                                  : 'badge badge-six'
                          }
                        >
                          {ev.badge}
                        </span>
                      </span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        seq #{ev.seq}
                      </span>
                    </div>
                    <strong style={{ display: 'block', marginTop: '0.35rem', fontSize: '0.9rem' }}>
                      {ev.title}
                    </strong>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      {ev.detail}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {/* Tab 3: Match Replay (#3) */}
        {activeTab === 'replay' && (
          <div className="replay-panel" aria-label="Interactive ball-by-ball match replay">
            <div className="replay-controls-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  style={{ minHeight: '38px', padding: '0.35rem 0.85rem' }}
                  disabled={replayBalls.length === 0 || replayLoading}
                  onClick={() => {
                    if (replayIndex >= replayBalls.length - 1) setReplayIndex(0);
                    setReplayPlaying((p) => !p);
                  }}
                >
                  {replayPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                  <span>{replayPlaying ? 'Pause' : 'Replay Match'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: '38px', padding: '0.35rem 0.65rem' }}
                  disabled={replayBalls.length === 0}
                  onClick={() => {
                    setReplayPlaying(false);
                    setReplayIndex(0);
                  }}
                  aria-label="Restart replay from first recorded ball"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }} role="group" aria-label="Replay playback speed">
                <FastForward size={14} aria-hidden="true" color="var(--text-muted)" />
                {([1, 2, 5] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    className={replaySpeed === spd ? 'btn' : 'btn btn-secondary'}
                    style={{ minHeight: '32px', padding: '0.2rem 0.55rem', fontSize: '0.78rem' }}
                    onClick={() => setReplaySpeed(spd)}
                    aria-pressed={replaySpeed === spd}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {replayLoading ? (
              <div className="empty-state">Loading match cycle deliveries for replay...</div>
            ) : !activeReplayBall ? (
              <div className="empty-state">No recorded deliveries yet to replay in this cycle.</div>
            ) : (
              <>
                <div style={{ margin: '0.65rem 0' }}>
                  <label htmlFor="replay-scrubber" className="field-hint" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span>
                      Ball {replayIndex + 1} of {replayBalls.length} ({activeReplayBall.over}.{activeReplayBall.ball})
                    </span>
                    <strong>
                      Score: {activeReplayBall.scoreRuns}/{activeReplayBall.scoreWickets}
                    </strong>
                  </label>
                  <input
                    id="replay-scrubber"
                    type="range"
                    min={0}
                    max={Math.max(0, replayBalls.length - 1)}
                    value={replayIndex}
                    onChange={(e) => {
                      setReplayPlaying(false);
                      setReplayIndex(Number(e.target.value));
                    }}
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="ball-item" style={{ borderColor: '#059669', background: '#ecfdf5' }}>
                  <div className="ball-header">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span className="ball-over-pill">
                        {activeReplayBall.over}.{activeReplayBall.ball}
                      </span>
                      <span className={getOutcomeBadge(activeReplayBall).className}>
                        {getOutcomeBadge(activeReplayBall).text}
                      </span>
                    </span>
                    <strong>
                      {activeReplayBall.scoreRuns}/{activeReplayBall.scoreWickets}
                    </strong>
                  </div>
                  <p style={{ margin: '0.4rem 0 0', fontSize: '0.88rem', fontWeight: 600 }}>
                    {activeReplayBall.batsmanName ?? 'Batter'} vs {activeReplayBall.bowlerName ?? 'Bowler'}
                  </p>
                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    {activeReplayBall.commentary?.trim() || buildSmartFallbackCommentary(activeReplayBall)}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
                  {replayBalls.slice(Math.max(0, replayIndex - 5), replayIndex + 1).map((b, offset) => {
                    const realIdx = Math.max(0, replayIndex - 5) + offset;
                    const isCurrent = realIdx === replayIndex;
                    return (
                      <button
                        key={b.seq}
                        type="button"
                        className={isCurrent ? 'badge badge-live' : 'badge'}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          setReplayPlaying(false);
                          setReplayIndex(realIdx);
                        }}
                      >
                        {b.over}.{b.ball}: {b.wicket ? 'W' : b.runs}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="summary-accordion" aria-labelledby={summaryHeadingId}>
        <h2 id={summaryHeadingId} className="disclosure-heading">
          <button
            type="button"
            className="disclosure-trigger"
            aria-expanded={summaryExpanded}
            aria-controls={summaryContentId}
            onClick={() => setSummaryExpanded(!summaryExpanded)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Sparkles size={15} aria-hidden="true" color="#059669" />
              <span>AI Innings {latestSummary?.innings ?? 1} Summary (3 Highlights)</span>
            </span>
            {summaryExpanded ? (
              <ChevronUp size={18} aria-hidden="true" />
            ) : (
              <ChevronDown size={18} aria-hidden="true" />
            )}
          </button>
        </h2>
        <div
          id={summaryContentId}
          hidden={!summaryExpanded}
          style={{ marginTop: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}
        >
          {latestSummary && latestSummary.highlights.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
              {latestSummary.highlights.map((h, i) => (
                <li key={i} style={{ marginBottom: '0.3rem' }}>
                  {h}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              Grounded 3-bullet innings summary generates automatically when an innings finishes.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
