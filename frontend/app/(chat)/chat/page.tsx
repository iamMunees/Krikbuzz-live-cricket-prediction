'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wifi } from 'lucide-react';
import { ChatPanel } from '@/components/ChatPanel';
import { MatchStrip } from '@/components/MatchStrip';
import { useAuth } from '@/contexts/AuthContext';
import { useMatch } from '@/contexts/MatchContext';
import { useLiveMatchSocket } from '@/hooks/useLiveMatchSocket';
import { apiClient } from '@/services/apiClient';
import type { ChatItem } from '@/types/cricket';

export default function ChatPage() {
  const { token } = useAuth();
  const { selectedMatchId, selectedFixture } = useMatch();
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isUpcoming = selectedFixture?.status === 'UPCOMING';

  const loadMessages = useCallback(async () => {
    if (isUpcoming) {
      setMessages([]);
      setLoading(false);
      setErrorMsg(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.getChatMessages(selectedMatchId);
      setMessages(res);
    } catch {
      setErrorMsg('Unable to fetch chat history right now.');
    } finally {
      setLoading(false);
    }
  }, [selectedMatchId, isUpcoming]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const handleChat = useCallback((msg: ChatItem) => {
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-80)));
  }, []);

  const socket = useLiveMatchSocket(
    selectedMatchId,
    0,
    {
      onBall: () => undefined,
      onCommentary: () => undefined,
      onChat: handleChat,
      onLeaderboard: () => undefined,
      onInningsSummary: () => undefined,
    },
    { enabled: !isUpcoming },
  );

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <h1 style={{ margin: 0 }}>Match Fan Chat</h1>
        <span className={socket.status === 'connected' ? 'badge badge-live' : 'badge badge-warn'}>
          <Wifi size={13} aria-hidden="true" />
          <span>
            {isUpcoming
              ? 'Pre-Match'
              : socket.status === 'connected'
                ? 'Live Connected'
                : socket.status === 'reconnecting'
                  ? 'Reconnecting...'
                  : 'Connecting...'}
          </span>
        </span>
      </div>

      <MatchStrip />

      {errorMsg && (
        <div className="status-banner status-banner-error" role="alert">
          <span>{errorMsg}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              socket.retryNow();
              void loadMessages();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {isUpcoming ? (
        <div className="empty-state">
          Fan chat opens when {selectedFixture?.shortTitle ?? 'this match'} goes live.
        </div>
      ) : (
        <ChatPanel
          matchId={selectedMatchId}
          roomLabel={selectedFixture?.shortTitle ?? selectedMatchId}
          messages={messages}
          loading={loading}
          token={token}
        />
      )}
    </>
  );
}
