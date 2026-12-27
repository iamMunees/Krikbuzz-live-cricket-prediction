'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { ApiError, apiClient } from '@/services/apiClient';
import {
  QUICK_ASK_PROMPTS,
  extractSpeechTranscript,
  mapSpeechErrorMessage,
  type SpeechResultListLike,
} from '@/services/voiceHelpers';

interface AskMatchPanelProps {
  matchId: string;
  isUpcoming?: boolean;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionEventLike {
  results: SpeechResultListLike;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function AskMatchPanel({ matchId, isUpcoming = false }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QaItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const [speakResponses, setSpeakResponses] = useState(true);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechConstructor()));
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore SpeechSynthesis cleanup failures.
        }
      }
    };
  }, []);

  const speakAnswer = useCallback(
    (answer: string) => {
      if (!speakResponses || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(answer);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS playback failures cleanly.
      }
    },
    [speakResponses],
  );

  const submitQuestion = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) {
        setErrorMsg('Please enter a question.');
        inputRef.current?.focus();
        return;
      }
      if (isUpcoming) {
        setErrorMsg('Ask Match answers live stats once this fixture starts.');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setErrorMsg('You are offline. Ask the Match requires an active internet connection.');
        return;
      }

      setAsking(true);
      setErrorMsg(null);
      try {
        const res = await apiClient.askMatch(matchId, trimmed);
        setHistory((prev) => [
          ...prev.slice(-4),
          { id: `${Date.now()}`, question: trimmed, answer: res.answer },
        ]);
        setQuestion('');
        speakAnswer(res.answer);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiError
            ? err.message
            : 'Ask Match assistant is temporarily unavailable.',
        );
      } finally {
        setAsking(false);
      }
    },
    [matchId, speakAnswer, isUpcoming],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  const stopVoiceRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionRef.current.abort();
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimTranscript('');
  }, []);

  const handleVoiceToggle = () => {
    if (listening) {
      stopVoiceRecognition();
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg('You are offline. Voice Ask Match requires an internet connection.');
      return;
    }

    const Recognition = getSpeechConstructor();
    if (!Recognition) {
      setErrorMsg(
        'Voice input is not supported in this browser. Type your question or tap a quick prompt.',
      );
      return;
    }

    setErrorMsg(null);
    setInterimTranscript('');

    const rec = new Recognition();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;

    rec.onstart = () => {
      setListening(true);
    };

    rec.onresult = (event) => {
      const { interim, final } = extractSpeechTranscript(event.results);
      if (interim) {
        setInterimTranscript(interim);
        setQuestion(interim);
      }
      if (final) {
        setInterimTranscript('');
        setQuestion(final);
        stopVoiceRecognition();
        void submitQuestion(final);
      }
    };

    rec.onerror = (ev) => {
      const msg = mapSpeechErrorMessage(ev?.error);
      if (msg) setErrorMsg(msg);
      recognitionRef.current = null;
      setListening(false);
      setInterimTranscript('');
    };

    rec.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    try {
      setListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setErrorMsg('Unable to start microphone input. Check microphone permissions.');
    }
  };

  const toggleSpeakResponses = () => {
    setSpeakResponses((prev) => {
      const next = !prev;
      if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore SpeechSynthesis cancel failures.
        }
      }
      return next;
    });
  };

  return (
    <section
      className="card"
      aria-labelledby="ask-heading"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (listening) {
            stopVoiceRecognition();
          }
          setErrorMsg(null);
        }
      }}
    >
      <div className="card-header">
        <h2 id="ask-heading" className="card-title">
          <Sparkles size={16} aria-hidden="true" color="var(--text-info)" />
          <span>AI Match Coach &amp; Explain</span>
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: '34px', padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
            aria-pressed={speakResponses}
            aria-label={speakResponses ? 'Mute spoken answers' : 'Read answers aloud'}
            onClick={toggleSpeakResponses}
          >
            {speakResponses ? (
              <Volume2 size={14} aria-hidden="true" />
            ) : (
              <VolumeX size={14} aria-hidden="true" />
            )}
            <span>{speakResponses ? 'Voice On' : 'Voice Off'}</span>
          </button>
          <span className="badge">Coach · Explain</span>
        </div>
      </div>

      {history.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
            marginBottom: '0.85rem',
          }}
        >
          {history.map((item) => (
            <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <div
                style={{
                  alignSelf: 'flex-end',
                  background: '#1d4ed8',
                  color: '#ffffff',
                  padding: '0.45rem 0.7rem',
                  borderRadius: '0.65rem',
                  fontSize: '0.85rem',
                  maxWidth: '90%',
                }}
              >
                {item.question}
              </div>
              <div
                role="status"
                style={{
                  alignSelf: 'flex-start',
                  background: 'var(--bg-surface-alt)',
                  border: '1px solid var(--border-subtle)',
                  padding: '0.55rem 0.75rem',
                  borderRadius: '0.65rem',
                  fontSize: '0.85rem',
                  color: 'var(--text-secondary)',
                }}
              >
                {item.answer}
              </div>
            </div>
          ))}
        </div>
      )}

      {listening && (
        <div
          role="status"
          aria-live="polite"
          className="status-banner status-banner-warn"
          style={{ marginBottom: '0.75rem', fontSize: '0.82rem' }}
        >
          <span>
            {interimTranscript
              ? `Listening: "${interimTranscript}"`
              : 'Listening... speak your match question (Press Esc to cancel)'}
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} aria-labelledby="ask-heading">
        <div className="field-group" style={{ marginBottom: '0.55rem' }}>
          <label htmlFor="ask-input" className="field-label">
            Ask about match stats (text or voice)
          </label>
          <span id="ask-hint" className="field-hint">
            {speechSupported
              ? 'Tap the microphone to speak, or enter a question below.'
              : 'Type a question or tap a quick prompt below.'}
          </span>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <input
              ref={inputRef}
              id="ask-input"
              name="question"
              type="text"
              maxLength={500}
              className="field-input"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              aria-describedby={errorMsg ? 'ask-error ask-hint' : 'ask-hint'}
              aria-invalid={errorMsg ? 'true' : undefined}
              enterKeyHint="search"
            />
            <button
              type="button"
              className={listening ? 'btn btn-mic-listening' : 'btn btn-secondary'}
              onClick={handleVoiceToggle}
              aria-pressed={listening}
              aria-label={listening ? 'Stop voice input' : 'Ask match with voice'}
              aria-disabled={!speechSupported || undefined}
            >
              {listening ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
            </button>
            <button
              type="submit"
              className="btn btn-primary-blue"
              disabled={asking}
              aria-label="Ask match question"
            >
              {asking ? '...' : <Send size={16} aria-hidden="true" />}
            </button>
          </div>
          {errorMsg && (
            <p id="ask-error" className="error-text" role="alert">
              {errorMsg}
            </p>
          )}
        </div>
      </form>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }} aria-label="Quick match questions">
        {QUICK_ASK_PROMPTS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="btn btn-secondary quick-ask-chip"
            disabled={asking}
            onClick={() => void submitQuestion(preset)}
          >
            {preset}
          </button>
        ))}
      </div>
      <p className="field-hint" role="note" style={{ margin: '0.55rem 0 0', fontSize: '0.75rem' }}>
        AI Q&amp;A may forward your match question and public scorecard context to configured
        third-party AI providers (Groq, Gemini, Cerebras, or OpenRouter). Avoid entering personal
        data.
      </p>
    </section>
  );
}
