import type { Request, Response } from 'express';
import type { IPushSubscriptionRepository } from '../../../domain/repositories/IPushSubscriptionRepository';
import type { PushNotificationChannel } from '../../../infrastructure/notification/push/PushNotificationChannel';

/**
 * HTTP controller serving VAPID public key and managing Web Push subscriptions.
 */
export function createNotificationController(params: {
  pushRepo: IPushSubscriptionRepository;
  pushChannel: PushNotificationChannel;
}) {
  return {
    getVapidKey: async (_req: Request, res: Response): Promise<void> => {
      res.status(200).json({
        enabled: params.pushChannel.isConfigured(),
        publicKey: params.pushChannel.getPublicKey(),
      });
    },

    subscribe: async (req: Request, res: Response): Promise<void> => {
      const body = req.body as {
        matchId: string;
        subscription: {
          endpoint: string;
          keys: { p256dh: string; auth: string };
        };
      };
      const saved = await params.pushRepo.upsertSubscription({
        userId: req.user?.id ?? null,
        matchId: body.matchId,
        endpoint: body.subscription.endpoint,
        p256dh: body.subscription.keys.p256dh,
        auth: body.subscription.keys.auth,
      });
      res.status(201).json({
        success: true,
        subscriptionId: saved.id,
        matchId: saved.matchId,
      });
    },

    unsubscribe: async (req: Request, res: Response): Promise<void> => {
      const body = req.body as { endpoint: string };
      await params.pushRepo.deleteByEndpoint(body.endpoint);
      res.status(200).json({ success: true });
    },
  };
}
