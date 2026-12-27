import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import vm from 'node:vm';
import {
  dispatchWicketNotification,
  formatWicketAlertMessage,
  resetWicketNotificationHistoryForTests,
  setWicketAlertsUserEnabled,
} from '../services/notifications.ts';
import {
  formatOfflineCachedTime,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from '../services/offlineCache.ts';
import {
  QUICK_ASK_PROMPTS,
  extractSpeechTranscript,
  mapSpeechErrorMessage,
} from '../services/voiceHelpers.ts';

function setupBrowserGlobals() {
  const store = new Map<string, string>();
  const shownNotifications: Array<{ title: string; options: Record<string, unknown> }> = [];

  class FakeNotification {
    static permission: NotificationPermission = 'granted';
    static async requestPermission(): Promise<NotificationPermission> {
      return FakeNotification.permission;
    }
    constructor(title: string, options: Record<string, unknown> = {}) {
      shownNotifications.push({ title, options });
    }
  }

  const fakeWin = {
    Notification: FakeNotification,
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => store.delete(k),
    },
  };
  (globalThis as unknown as Record<string, unknown>).window = fakeWin;

  (globalThis as unknown as Record<string, unknown>).Notification = FakeNotification;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        ready: Promise.resolve({
          showNotification: async (title: string, options: Record<string, unknown>) => {
            shownNotifications.push({ title, options });
          },
        }),
      },
    },
  });

  return { store, shownNotifications, FakeNotification };
}

describe('Wicket Push Notifications, Offline PWA & Voice Ask Match', () => {
  beforeEach(() => {
    resetWicketNotificationHistoryForTests();
  });

  it('dispatches deduplicated Service Worker wicket notifications and respects mute toggle', async () => {
    const { shownNotifications } = setupBrowserGlobals();

    const wicketBall = {
      seq: 42,
      over: 6,
      ball: 4,
      runs: 0,
      wicket: true,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      scoreRuns: 64,
      scoreWickets: 2,
    };

    const formatted = formatWicketAlertMessage(wicketBall);
    assert.equal(formatted.title, 'WICKET! · Over 6.4');
    assert.match(formatted.body, /Virat Kohli is Out!/);
    assert.match(formatted.body, /Score: 64\/2/);

    // Non-wicket ball is ignored
    const dotResult = await dispatchWicketNotification({ ...wicketBall, seq: 41, wicket: false });
    assert.equal(dotResult, false);
    assert.equal(shownNotifications.length, 0);

    // Live wicket notifies once via ServiceWorkerRegistration.showNotification
    const first = await dispatchWicketNotification(wicketBall);
    assert.equal(first, true);
    assert.equal(shownNotifications.length, 1);
    assert.equal(shownNotifications[0].options.icon, '/icons/icon-192.png');
    assert.equal(shownNotifications[0].options.tag, 'wicket-42');

    // Duplicate seq is suppressed
    const duplicate = await dispatchWicketNotification(wicketBall);
    assert.equal(duplicate, false);
    assert.equal(shownNotifications.length, 1);

    // Muting user preference suppresses subsequent notifications
    setWicketAlertsUserEnabled(false);
    const muted = await dispatchWicketNotification({ ...wicketBall, seq: 43 });
    assert.equal(muted, false);
    assert.equal(shownNotifications.length, 1);
  });

  it('saves, merges, and restores offline scorecard snapshots cleanly', () => {
    const { store } = setupBrowserGlobals();

    const saved1 = saveOfflineSnapshot({
      balls: [
        {
          seq: 10,
          over: 1,
          ball: 4,
          runs: 4,
          wicket: false,
          scoreRuns: 18,
          scoreWickets: 0,
          commentary: 'Crisp cover drive.',
        },
      ],
    });
    assert.ok(saved1?.cachedAt);

    const saved2 = saveOfflineSnapshot({
      leaderboard: [
        { userId: 'u1', userName: 'Munees', totalPoints: 20, correctPredictions: 2, rank: 1 },
      ],
    });
    assert.equal(saved2?.balls.length, 1);
    assert.equal(saved2?.balls[0].commentary, 'Crisp cover drive.');
    assert.equal(saved2?.leaderboard.length, 1);

    const loaded = loadOfflineSnapshot();
    assert.ok(loaded);
    assert.equal(loaded.balls[0].seq, 10);
    assert.equal(formatOfflineCachedTime(loaded.cachedAt).length > 0, true);

    // Corrupted JSON falls back cleanly to null
    store.set('livecricket_offline_snapshot_v1', '{bad-json');
    assert.equal(loadOfflineSnapshot(), null);
  });

  it('extracts interim + final speech transcripts and maps Speech API errors cleanly', () => {
    const extracted = extractSpeechTranscript({
      length: 2,
      0: { isFinal: true, 0: { transcript: 'Who is' } },
      1: { isFinal: false, 0: { transcript: 'top scorer' } },
    });
    assert.equal(extracted.final, 'Who is');
    assert.equal(extracted.interim, 'top scorer');

    assert.match(mapSpeechErrorMessage('not-allowed'), /Microphone permission denied/);
    assert.match(mapSpeechErrorMessage('audio-capture'), /No microphone detected/);
    assert.match(mapSpeechErrorMessage('network'), /internet connection/);
    assert.equal(mapSpeechErrorMessage('aborted'), '');
    assert.ok(QUICK_ASK_PROMPTS.includes('Current score?'));
  });

  it('executes sw.js for offline scorecard API caching, navigation fallback, and web push wickets', async () => {
    const frontendRoot = path.resolve(import.meta.dirname, '..');
    const manifestRaw = fs.readFileSync(path.join(frontendRoot, 'public/manifest.webmanifest'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      icons: Array<{ src: string; sizes: string; type: string }>;
      start_url: string;
      display: string;
    };
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.display, 'standalone');
    for (const icon of manifest.icons) {
      const iconPath = path.join(frontendRoot, 'public', icon.src.replace(/^\//, ''));
      assert.equal(fs.existsSync(iconPath), true, `Missing PWA icon ${icon.src}`);
    }

    const cacheStore = new Map<string, Response>();
    const fakeCache = {
      addAll: async () => undefined,
      match: async (req: Request | string) => {
        const key = typeof req === 'string' ? req : req.url;
        return cacheStore.get(key) ?? cacheStore.get(`http://localhost:3000${key}`);
      },
      put: async (req: Request | string, res: Response) => {
        const key = typeof req === 'string' ? req : req.url;
        cacheStore.set(key, res);
      },
    };

    const listeners = new Map<string, (ev: unknown) => void>();
    const swNotifications: Array<{ title: string; options: Record<string, unknown> }> = [];
    let fetchOnline = true;

    const sandbox: Record<string, unknown> = {
      URL,
      Response,
      Request,
      Headers,
      caches: {
        open: async () => fakeCache,
        match: async (req: Request | string) => fakeCache.match(req),
        keys: async () => ['livecricket-pwa-v1'],
        delete: async () => true,
      },
      fetch: async (req: Request | string) => {
        if (!fetchOnline) throw new Error('Network offline');
        const url = typeof req === 'string' ? req : req.url;
        if (url.includes('/matches/demo')) {
          return new Response(JSON.stringify({ success: true, match: { runs: 99, wickets: 2 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('<html>Cached App</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      },
      self: {
        location: { origin: 'http://localhost:3000' },
        skipWaiting: () => undefined,
        clients: {
          claim: () => undefined,
          matchAll: async () => [],
          openWindow: async () => undefined,
        },
        registration: {
          showNotification: async (title: string, options: Record<string, unknown>) => {
            swNotifications.push({ title, options });
          },
        },
        addEventListener: (name: string, fn: (ev: unknown) => void) => {
          listeners.set(name, fn);
        },
      },
    };

    const swCode = fs.readFileSync(path.join(frontendRoot, 'public/sw.js'), 'utf8');
    vm.runInNewContext(swCode, sandbox);

    // 1. Online fetch caches scorecard API response
    const fetchListener = listeners.get('fetch');
    assert.ok(fetchListener);

    let onlineApiPromise: Promise<Response> | null = null;
    fetchListener({
      request: new Request('http://localhost:5000/api/v1/matches/demo'),
      respondWith: (p: Promise<Response>) => {
        onlineApiPromise = p;
      },
    });
    const onlineRes = await onlineApiPromise!;
    assert.equal(onlineRes.status, 200);

    // 2. Online home navigation populates shell cache
    let navOnlinePromise: Promise<Response> | null = null;
    fetchListener({
      request: { url: 'http://localhost:3000/', method: 'GET', mode: 'navigate' },
      respondWith: (p: Promise<Response>) => {
        navOnlinePromise = p;
      },
    });
    assert.equal((await navOnlinePromise!).status, 200);

    // 3. Offline scorecard API fetch returns cached JSON!
    fetchOnline = false;
    let offlineApiPromise: Promise<Response> | null = null;
    fetchListener({
      request: new Request('http://localhost:5000/api/v1/matches/demo'),
      respondWith: (p: Promise<Response>) => {
        offlineApiPromise = p;
      },
    });
    const offlineApiRes = await offlineApiPromise!;
    assert.equal(offlineApiRes.status, 200);
    const offlineData = (await offlineApiRes.json()) as { match: { runs: number } };
    assert.equal(offlineData.match.runs, 99);

    // 4. Offline navigation returns cached HTML shell
    let offlineNavPromise: Promise<Response> | null = null;
    fetchListener({
      request: { url: 'http://localhost:3000/leaderboard', method: 'GET', mode: 'navigate' },
      respondWith: (p: Promise<Response>) => {
        offlineNavPromise = p;
      },
    });
    const offlineNavRes = await offlineNavPromise!;
    assert.equal(offlineNavRes.status, 200);

    // 5. SW Web Push listener displays wicket notification
    const pushListener = listeners.get('push');
    assert.ok(pushListener);
    let pushWaitPromise: Promise<unknown> | null = null;
    pushListener({
      data: {
        json: () => ({
          title: 'WICKET! · Over 10.2',
          body: 'Rohit Sharma is Out! Score: 88/3',
          tag: 'wicket-62',
        }),
      },
      waitUntil: (p: Promise<unknown>) => {
        pushWaitPromise = p;
      },
    });
    await pushWaitPromise;
    assert.equal(swNotifications.length, 1);
    assert.equal(swNotifications[0].title, 'WICKET! · Over 10.2');
    assert.equal(swNotifications[0].options.icon, '/icons/icon-192.png');
  });
});
