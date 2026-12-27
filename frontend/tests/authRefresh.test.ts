import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  AUTH_HINT_KEY,
  AUTH_STORAGE_KEY,
  clearStoredSession,
  isJwtExpired,
  readStoredSession,
  refreshAccessTokenSingleFlight,
  writeStoredSession,
} from '../services/authSession.ts';

function makeJwtWithExp(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'u1', role: 'fan', exp: expSeconds })).toString(
    'base64url',
  );
  return `${header}.${payload}.sig`;
}

function mockBrowserStorage() {
  const store = new Map<string, string>();
  const events: Array<unknown> = [];

  (globalThis as unknown as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => store.delete(k),
    },
    dispatchEvent: (ev: unknown) => {
      events.push(ev);
      return true;
    },
  };
  return { store, events };
}

describe('Frontend Auth Session & Single-Flight Refresh', () => {
  beforeEach(() => {
    mockBrowserStorage();
    clearStoredSession();
  });

  it('detects expired vs valid JWT tokens safely and keeps JWT secrets out of localStorage', () => {
    const { store } = mockBrowserStorage();
    const past = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    const future = makeJwtWithExp(Math.floor(Date.now() / 1000) + 300);

    assert.equal(isJwtExpired(past, 15), true);
    assert.equal(isJwtExpired(future, 15), false);
    assert.equal(isJwtExpired('malformed-token', 15), true);

    writeStoredSession({
      user: { id: 'u1', name: 'Munees', email: 'm@test.com', role: 'fan' },
      token: future,
      refreshToken: 'secret-refresh-token',
    });

    assert.equal(store.has(AUTH_STORAGE_KEY), false);
    assert.equal(store.get(AUTH_HINT_KEY), '1');
    assert.equal(readStoredSession()?.token, future);
  });

  it('deduplicates concurrent cookie-backed refresh calls into one single-flight /auth/refresh request', async () => {
    const staleToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 30);
    const freshToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);

    writeStoredSession({
      user: { id: 'u1', name: 'Munees', email: 'm@test.com', role: 'fan' },
      token: staleToken,
    });

    let fetchCalls = 0;
    let sawCsrfHeader = false;
    globalThis.fetch = (async (_url, init) => {
      fetchCalls += 1;
      const headers = new Headers(init?.headers);
      sawCsrfHeader =
        headers.get('X-Requested-With') === 'LiveCricket' && init?.credentials === 'include';
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({
          user: { id: 'u1', name: 'Munees', email: 'm@test.com', role: 'fan' },
          token: freshToken,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const [t1, t2] = await Promise.all([
      refreshAccessTokenSingleFlight(staleToken, 'http://localhost:5000/api/v1'),
      refreshAccessTokenSingleFlight(staleToken, 'http://localhost:5000/api/v1'),
    ]);

    assert.equal(fetchCalls, 1);
    assert.equal(sawCsrfHeader, true);
    assert.equal(t1, freshToken);
    assert.equal(t2, freshToken);
    assert.equal(readStoredSession()?.token, freshToken);
  });

  it('clears stale session on 401 refresh rejection but preserves session during offline network errors', async () => {
    const { store } = mockBrowserStorage();
    const staleToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 30);

    writeStoredSession({
      user: { id: 'u1', name: 'Munees', email: 'm@test.com', role: 'fan' },
      token: staleToken,
    });

    // Transient network error preserves session hint across offline reload
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const netFailResult = await refreshAccessTokenSingleFlight(
      staleToken,
      'http://localhost:5000/api/v1',
    );
    assert.equal(netFailResult, null);
    assert.equal(store.get(AUTH_HINT_KEY), '1');

    // Server 401 invalid refresh token clears session cleanly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Invalid or expired refresh token' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const rejectedResult = await refreshAccessTokenSingleFlight(
      staleToken,
      'http://localhost:5000/api/v1',
    );
    assert.equal(rejectedResult, null);
    assert.equal(store.has(AUTH_HINT_KEY), false);
    assert.equal(readStoredSession(), null);
  });
});
