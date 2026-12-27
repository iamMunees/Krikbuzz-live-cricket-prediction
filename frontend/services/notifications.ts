import type { BallItem } from '@/types/cricket';

const ALERTS_PREF_KEY = 'livecricket_wicket_alerts_enabled';
const notifiedWicketSeqs = new Set<number>();

export type WicketNotificationPermission = NotificationPermission | 'unsupported';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): WicketNotificationPermission {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isWicketAlertsUserEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(ALERTS_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setWicketAlertsUserEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ALERTS_PREF_KEY, String(enabled));
  } catch {
    // Ignore storage quota restrictions.
  }
}

/**
 * Registers the PWA Service Worker cleanly with root scope and no-cache script updates.
 */
export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  } catch {
    return null;
  }
}

/**
 * Displays a notification using the active Service Worker when ready, falling back to window.Notification.
 */
async function showPlatformNotification(
  title: string,
  options: NotificationOptions & { renotify?: boolean; vibrate?: number[] },
): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') return false;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (registration && 'showNotification' in registration) {
        await registration.showNotification(title, options);
        return true;
      }
    } catch {
      // Fall back to direct Notification constructor below.
    }
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Prompts browser notification permission and sends a one-time confirmation notification if granted.
 */
export async function requestWicketNotificationPermission(): Promise<WicketNotificationPermission> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      setWicketAlertsUserEnabled(true);
      await registerAppServiceWorker();
      await showPlatformNotification('Wicket Alerts Active', {
        body: 'You will receive live push notifications whenever a wicket falls.',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: 'livecricket-alerts-enabled',
      });
    }
    return permission;
  } catch {
    return getNotificationPermission();
  }
}

export function formatWicketAlertMessage(ball: BallItem): { title: string; body: string } {
  const batter = ball.batsmanName ?? 'Batter';
  const bowler = ball.bowlerName ? ` (b. ${ball.bowlerName})` : '';
  return {
    title: `WICKET! · Over ${ball.over}.${ball.ball}`,
    body: `${batter} is Out!${bowler} Score: ${ball.scoreRuns}/${ball.scoreWickets}`,
  };
}

export function formatTurningPointAlert(ball: BallItem): { title: string; body: string } | null {
  const totalBalls = ball.over * 6 + ball.ball;
  const crr = totalBalls > 0 ? ball.scoreRuns / (totalBalls / 6) : 0;
  if (ball.wicket && totalBalls >= 6 && crr < 7) {
    return {
      title: 'Big Turning Point!',
      body: `Wicket falls & RR dropped below 7 (${crr.toFixed(2)}). Batting team under pressure.`,
    };
  }
  if (!ball.wicket && ball.ball === 6 && totalBalls >= 12 && crr < 7) {
    return {
      title: 'Big Turning Point!',
      body: `RR dropped below 7 (${crr.toFixed(2)} RPO). Batting team under pressure.`,
    };
  }
  return null;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData =
    typeof atob === 'function' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    isNotificationSupported()
  );
}

/**
 * Registers the browser's PushSubscription with the backend VAPID endpoint when supported & granted.
 */
export async function subscribeToWebPush(apiBase: string, matchId = 'demo'): Promise<boolean> {
  if (!isWebPushSupported() || getNotificationPermission() !== 'granted') {
    return false;
  }

  try {
    const registration = (await registerAppServiceWorker()) ?? (await navigator.serviceWorker.ready);
    if (!registration?.pushManager) return false;

    const keyRes = await fetch(`${apiBase}/notifications/vapid-public-key`, {
      cache: 'no-store',
    });
    if (!keyRes.ok) return false;
    const keyData = (await keyRes.json()) as { enabled?: boolean; publicKey?: string | null };
    if (!keyData.enabled || !keyData.publicKey) return false;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as unknown as BufferSource,
      });
    }

    const subJson = subscription.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return false;
    }

    const subRes = await fetch(`${apiBase}/notifications/subscribe`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId,
        subscription: {
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
        },
      }),
    });
    return subRes.ok;
  } catch {
    return false;
  }
}

/**
 * Unsubscribes any active W3C PushSubscription cleanly on mute.
 */
export async function unsubscribeFromWebPush(apiBase: string): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration?.pushManager?.getSubscription();
    if (!existing) return;
    await fetch(`${apiBase}/notifications/subscribe`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: existing.endpoint }),
    }).catch(() => undefined);
    await existing.unsubscribe();
  } catch {
    // Ignore push unsubscribe failures gracefully.
  }
}

/**
 * Dispatches a deduplicated browser/SW push notification for a live wicket delivery.
 */
export async function dispatchWicketNotification(ball: BallItem): Promise<boolean> {
  if (!ball.wicket) return false;
  if (notifiedWicketSeqs.has(ball.seq)) return false;
  notifiedWicketSeqs.add(ball.seq);

  if (getNotificationPermission() !== 'granted' || !isWicketAlertsUserEnabled()) {
    return false;
  }

  const { title, body } = formatWicketAlertMessage(ball);
  return showPlatformNotification(title, {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `wicket-${ball.seq}`,
    renotify: true,
    vibrate: [150, 60, 150],
    data: { url: '/', seq: ball.seq },
  });
}

export function resetWicketNotificationHistoryForTests(): void {
  notifiedWicketSeqs.clear();
}
