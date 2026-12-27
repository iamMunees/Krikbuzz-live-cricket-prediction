import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LANGUAGE_OPTIONS,
  PERSONALITY_OPTIONS,
  STYLE_OPTIONS,
  VOICE_PROFILE_OPTIONS,
  VOICE_SPEED_OPTIONS,
  detectBrowserLanguage,
  isImportantClientEvent,
} from '../services/voiceCommentaryClient.ts';

describe('Multi-Language & AI Voice Commentary Client Helpers', () => {
  it('auto-detects supported Indian locales and falls back to English', () => {
    assert.equal(detectBrowserLanguage('ta-IN'), 'ta');
    assert.equal(detectBrowserLanguage('hi-IN'), 'hi');
    assert.equal(detectBrowserLanguage('te-IN'), 'te');
    assert.equal(detectBrowserLanguage('kn-IN'), 'kn');
    assert.equal(detectBrowserLanguage('ml-IN'), 'ml');
    assert.equal(detectBrowserLanguage('es-ES'), 'en');
  });

  it('exposes expected languages, styles, generic personalities, voices, and speeds', () => {
    assert.deepEqual(
      LANGUAGE_OPTIONS.map((l) => l.code),
      ['en', 'ta', 'hi', 'te', 'kn', 'ml'],
    );
    assert.equal(STYLE_OPTIONS.length, 5);
    assert.equal(PERSONALITY_OPTIONS.length, 4);
    assert.equal(VOICE_PROFILE_OPTIONS.length, 4);
    assert.deepEqual([...VOICE_SPEED_OPTIONS], [0.75, 1, 1.25, 1.5]);
  });

  it('gates spoken commentary strictly to important events', () => {
    const base = { seq: 1, over: 1, ball: 1, scoreRuns: 10, scoreWickets: 0 };
    assert.equal(isImportantClientEvent({ ...base, runs: 0, wicket: false }), false);
    assert.equal(isImportantClientEvent({ ...base, runs: 1, wicket: false }), false);
    assert.equal(isImportantClientEvent({ ...base, runs: 2, wicket: false }), false);
    assert.equal(isImportantClientEvent({ ...base, runs: 4, wicket: false }), true);
    assert.equal(isImportantClientEvent({ ...base, runs: 6, wicket: false }), true);
    assert.equal(isImportantClientEvent({ ...base, runs: 0, wicket: true }), true);
  });
});
