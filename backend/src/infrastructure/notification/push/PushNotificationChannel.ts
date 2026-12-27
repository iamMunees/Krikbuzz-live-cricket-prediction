import webPush from 'web-push';
import type { IPushSubscriptionRepository } from '../../../domain/repositories/IPushSubscriptionRepository';
import type { EventBus } from '../../events/EventBus';
import { getLogger } from '../../observability/logger';
import type { INotificationChannel } from '../INotificationChannel';

export interface PushNotificationOptions {
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  isProduction?: boolean;
  enabled?: boolean;
  repo?: IPushSubscriptionRepository;
  sender?: (
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options?: { vapidDetails?: { subject: string; publicKey: string; privateKey: string } },
  ) => Promise<unknown>;
}

/**
 * Real W3C Web Push (VAPID) notification channel with expired-subscription cleanup.
 */
export class PushNotificationChannel implements INotificationChannel {
  public readonly type = 'push' as const;
  private readonly publicKey: string | null;
  private readonly privateKey: string | null;
  private readonly subject: string;
  private readonly enabled: boolean;

  constructor(private readonly options: PushNotificationOptions = {}) {
    this.enabled = options.enabled !== false;
    this.subject = options.vapidSubject ?? 'mailto:alerts@livecricket.local';

    if (options.vapidPublicKey && options.vapidPrivateKey) {
      this.publicKey = options.vapidPublicKey;
      this.privateKey = options.vapidPrivateKey;
    } else if (options.isProduction) {
      // Never generate ephemeral keys in production (restarts would invalidate existing PushSubscriptions).
      this.publicKey = null;
      this.privateKey = null;
      if (this.enabled) {
        getLogger().error(
          'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are missing in production; Web Push disabled.',
        );
      }
    } else if (this.enabled && !options.sender) {
      // Ephemeral VAPID keys enable immediate Web Push verification in non-production environments.
      const generated = webPush.generateVAPIDKeys();
      this.publicKey = generated.publicKey;
      this.privateKey = generated.privateKey;
    } else {
      this.publicKey = options.vapidPublicKey ?? null;
      this.privateKey = options.vapidPrivateKey ?? null;
    }
  }

  getPublicKey(): string | null {
    return this.enabled ? this.publicKey : null;
  }

  isConfigured(): boolean {
    return Boolean(this.enabled && this.publicKey && this.privateKey);
  }

  registerEventHandlers(eventBus: EventBus): void {
    eventBus.subscribe('BallCreated', async (event) => {
      if (!this.enabled) return;
      if (!event.wicket) return;
      const batter = event.batsmanName ?? 'Batter';
      const bowler = event.bowlerName ? ` (b. ${event.bowlerName})` : '';
      const legalBalls = event.over * 6 + event.ball;
      const crr = legalBalls > 0 ? event.scoreRuns / (legalBalls / 6) : 0;
      const insight =
        legalBalls >= 6 && crr < 7
          ? ` — Turning Point! RR dropped to ${crr.toFixed(2)}. Batting team under pressure.`
          : '';
      await this.sendToMatch(event.matchId, {
        title: `WICKET! · Over ${event.over}.${event.ball}`,
        body: `${batter} is Out!${bowler} Score: ${event.scoreRuns}/${event.scoreWickets}${insight}`,
        url: '/',
        tag: `wicket-${event.matchId}-${event.seq}`,
      });
    });

    eventBus.subscribe('OverFinished', async (event) => {
      if (!this.enabled) return;
      const rr = event.totalRuns / Math.max(event.overNumber + 1, 1);
      if (event.overNumber >= 1 && rr < 7) {
        await this.sendToMatch(event.matchId, {
          title: 'Big Turning Point!',
          body: `RR dropped below 7 (${rr.toFixed(2)} RPO). Batting team under pressure.`,
          url: '/',
          tag: `turning-point-rr-${event.matchId}-${event.overNumber}`,
        });
      } else if (event.overRuns >= 16) {
        await this.sendToMatch(event.matchId, {
          title: 'Big Turning Point!',
          body: `${event.overRuns} runs smashed in Over ${event.overNumber + 1}! Momentum swings batting way.`,
          url: '/',
          tag: `turning-point-surge-${event.matchId}-${event.overNumber}`,
        });
      }
    });
  }

  async sendToMatch(
    matchId: string,
    payload: { title: string; body: string; url?: string; tag?: string },
  ): Promise<{ sent: number; pruned: number }> {
    if (!this.enabled || !this.options.repo) {
      return { sent: 0, pruned: 0 };
    }
    if (!this.options.sender && (!this.publicKey || !this.privateKey)) {
      return { sent: 0, pruned: 0 };
    }

    const subscriptions = await this.options.repo.listByMatch(matchId);
    if (subscriptions.length === 0) {
      return { sent: 0, pruned: 0 };
    }

    const serialized = JSON.stringify(payload);
    let sent = 0;
    let pruned = 0;
    const logger = getLogger();

    const dispatchFn =
      this.options.sender ?? ((sub, data, reqOpts) => webPush.sendNotification(sub, data, reqOpts));

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await dispatchFn(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            serialized,
            this.publicKey && this.privateKey
              ? {
                  vapidDetails: {
                    subject: this.subject,
                    publicKey: this.publicKey,
                    privateKey: this.privateKey,
                  },
                }
              : undefined,
          );
          sent += 1;
        } catch (err) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await this.options.repo?.deleteByEndpoint(sub.endpoint);
            pruned += 1;
          } else {
            logger.warn(
              { endpoint: sub.endpoint, statusCode, err },
              'Web Push delivery failed for subscription',
            );
          }
        }
      }),
    );

    return { sent, pruned };
  }

  async send(target: string, payload: unknown): Promise<void> {
    if (this.options.repo && payload && typeof payload === 'object') {
      const p = payload as { title?: string; body?: string; url?: string; tag?: string };
      await this.sendToMatch(target, {
        title: p.title ?? 'LiveCricket Update',
        body: p.body ?? 'Match update',
        url: p.url,
        tag: p.tag,
      });
      return;
    }
    getLogger().debug({ target, payload }, 'Push notification dispatched');
  }
}
