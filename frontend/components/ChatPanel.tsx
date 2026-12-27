'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDown, MessageSquare, Send } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiClient } from '@/services/apiClient';
import type { ChatItem } from '@/types/cricket';

interface ChatPanelProps {
  matchId: string;
  messages: ChatItem[];
  loading: boolean;
  token: string | null;
  roomLabel?: string;
}

const AVATAR_PALETTES = [
  'linear-gradient(135deg, #1d4ed8, #1e40af)',
  'linear-gradient(135deg, #047857, #065f46)',
  'linear-gradient(135deg, #7c3aed, #5b21b6)',
  'linear-gradient(135deg, #b45309, #92400e)',
  'linear-gradient(135deg, #be185d, #9d174d)',
  'linear-gradient(135deg, #0f766e, #115e59)',
  'linear-gradient(135deg, #4338ca, #312e81)',
  'linear-gradient(135deg, #b91c1c, #7f1d1d)',
] as const;

function getStableAvatarColor(username: string): string {
  const normalized = username.trim().toLowerCase() || 'fan';
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
}

function getStableInitials(username: string): string {
  const parts = username.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPanel({ matchId, messages, loading, token, roomLabel }: ChatPanelProps) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blockedAlert, setBlockedAlert] = useState<string | null>(null);
  const [recentTimestamps, setRecentTimestamps] = useState<number[]>([]);
  const [unreadWhileScrolled, setUnreadWhileScrolled] = useState(0);
  const [chatAnnouncement, setChatAnnouncement] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const justSentRef = useRef<boolean>(false);
  const hydratedRef = useRef<boolean>(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const lastAnnouncementRef = useRef<string>('');
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sentIn10s = recentTimestamps.filter((ts) => Date.now() - ts < 10000).length;

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setUnreadWhileScrolled(0);
  }, []);

  // Reset tracking when switching match rooms.
  useEffect(() => {
    hydratedRef.current = false;
    seenIdsRef.current = new Set();
    isNearBottomRef.current = true;
    setUnreadWhileScrolled(0);
    setChatAnnouncement('');
  }, [matchId]);

  useEffect(() => {
    if (loading && messages.length === 0) return;

    if (!hydratedRef.current) {
      for (const m of messages) seenIdsRef.current.add(m.id);
      hydratedRef.current = true;
      requestAnimationFrame(() => {
        scrollToBottom('auto');
      });
      return;
    }

    const newlyArrived = messages.filter((m) => !seenIdsRef.current.has(m.id));
    for (const m of newlyArrived) seenIdsRef.current.add(m.id);

    if (newlyArrived.length === 0) return;

    if (isNearBottomRef.current || justSentRef.current) {
      justSentRef.current = false;
      requestAnimationFrame(() => {
        scrollToBottom('smooth');
      });
    } else {
      setUnreadWhileScrolled((prev) => prev + newlyArrived.length);
    }

    // Announce only genuinely new chat messages through aria-live (debounced, never on WS reconnect).
    if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    announceTimerRef.current = setTimeout(() => {
      const latest = newlyArrived[newlyArrived.length - 1];
      let nextMsg =
        newlyArrived.length === 1
          ? `New message from ${latest.user}: ${latest.text}`
          : `${newlyArrived.length} new chat messages. Latest from ${latest.user}: ${latest.text}`;
      if (nextMsg === lastAnnouncementRef.current) {
        nextMsg += '\u00A0';
      }
      lastAnnouncementRef.current = nextMsg;
      setChatAnnouncement(nextMsg);
    }, 450);
  }, [messages, loading, scrollToBottom]);

  useEffect(() => {
    return () => {
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    };
  }, []);

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 72;
    isNearBottomRef.current = nearBottom;
    if (nearBottom && unreadWhileScrolled > 0) {
      setUnreadWhileScrolled(0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a message before sending.');
      inputRef.current?.focus();
      return;
    }

    setSending(true);
    setErrorMsg(null);
    setBlockedAlert(null);
    justSentRef.current = true;
    try {
      await apiClient.postChatMessage({ matchId, message: trimmed }, token);
      setText('');
      const now = Date.now();
      setRecentTimestamps((prev) => [...prev.filter((t) => now - t < 10000), now]);
    } catch (err) {
      justSentRef.current = false;
      if (err instanceof ApiError && err.status === 422) {
        setBlockedAlert('[Block Alert] Message blocked (HTTP 422): ' + err.message);
      } else if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to send chat message.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setErrorMsg(null);
      setBlockedAlert(null);
    }
    if (e.key === 'Enter' && e.nativeEvent.isComposing) {
      e.preventDefault();
    }
  };

  return (
    <section className="card chat-panel" aria-labelledby="chat-heading">
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {chatAnnouncement}
      </div>

      <div className="card-header" style={{ flexShrink: 0 }}>
        <h2 id="chat-heading" className="card-title">
          <MessageSquare size={16} aria-hidden="true" color="var(--text-muted)" />
          <span>Fan Chat ({roomLabel ?? matchId})</span>
        </h2>
        <span className="badge badge-warn">Limit: 5 msgs / 10s</span>
      </div>

      <div className="chat-body">
        {loading && messages.length === 0 ? (
          <ul
            className="scroll-list chat-message-list skeleton"
            aria-busy="true"
            inert
            aria-hidden="true"
          >
            {[0, 1, 2].map((idx) => (
              <li key={idx}>Loading recent fan chat messages...</li>
            ))}
          </ul>
        ) : messages.length === 0 ? (
          <div className="empty-state">No messages yet. Start the conversation!</div>
        ) : (
          <ul
            ref={listRef}
            onScroll={handleListScroll}
            className="scroll-list chat-message-list"
            aria-label="Chat messages"
          >
            {messages.map((m) => {
              const isOwn = Boolean(user?.name && user.name === m.user);
              const timeStr = formatMessageTime(m.createdAt);
              return (
                <li key={m.id} className="chat-message-row">
                  <span
                    className="avatar-circle"
                    aria-hidden="true"
                    style={{ background: getStableAvatarColor(m.user) }}
                  >
                    {getStableInitials(m.user)}
                  </span>
                  <div className={isOwn ? 'chat-bubble chat-bubble-own' : 'chat-bubble'}>
                    <div className="chat-bubble-meta">
                      <span className="chat-username">
                        {m.user}
                        {isOwn && <span className="chat-you-tag">You</span>}
                      </span>
                      {timeStr && (
                        <time dateTime={m.createdAt} className="chat-timestamp">
                          {timeStr}
                        </time>
                      )}
                    </div>
                    <div className="chat-text">{m.text}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {unreadWhileScrolled > 0 && (
          <button
            type="button"
            className="btn btn-primary-blue chat-jump-btn"
            onClick={() => scrollToBottom('smooth')}
          >
            <ArrowDown size={14} aria-hidden="true" />
            <span>
              {unreadWhileScrolled} new {unreadWhileScrolled === 1 ? 'message' : 'messages'}
            </span>
          </button>
        )}
      </div>

      <div className="chat-composer">
        {blockedAlert && (
          <div
            className="status-banner status-banner-error"
            role="alert"
            style={{ marginBottom: '0.65rem' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{blockedAlert}</span>
            </span>
          </div>
        )}

        {!token ? (
          <div className="empty-state" style={{ padding: '0.75rem' }}>
            <Link href="/login" className="nav-link" style={{ textDecoration: 'underline', minHeight: '36px' }}>
              Sign in to join fan chat
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} aria-labelledby="chat-heading">
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label htmlFor="chat-input" className="field-label">
                Chat message
              </label>
              <span id="chat-hint" className="field-hint">
                Rate limit: {sentIn10s}/5 msgs sent in 10s · max 250 chars
              </span>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <input
                  ref={inputRef}
                  id="chat-input"
                  name="message"
                  type="text"
                  maxLength={250}
                  className="field-input"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  onKeyDown={handleKeyDown}
                  aria-describedby={errorMsg ? 'chat-error chat-hint' : 'chat-hint'}
                  aria-invalid={errorMsg ? 'true' : undefined}
                  enterKeyHint="send"
                />
                <button
                  type="submit"
                  className="btn btn-primary-blue"
                  disabled={sending}
                  aria-label="Send chat message"
                >
                  <Send size={16} aria-hidden="true" />
                </button>
              </div>
              {errorMsg && (
                <p id="chat-error" className="error-text" role="alert">
                  {errorMsg}
                </p>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
