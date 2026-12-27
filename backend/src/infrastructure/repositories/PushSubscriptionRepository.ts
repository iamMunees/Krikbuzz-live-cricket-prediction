import type { PrismaClient } from '@prisma/client';
import type {
  IPushSubscriptionRepository,
  PushSubscriptionEntity,
  UpsertPushSubscriptionInput,
} from '../../domain/repositories/IPushSubscriptionRepository';

/**
 * Prisma-backed repository storing W3C Web Push VAPID subscriptions cleanly per match.
 */
export class PushSubscriptionRepository implements IPushSubscriptionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertSubscription(input: UpsertPushSubscriptionInput): Promise<PushSubscriptionEntity> {
    return this.prisma.pushSubscriptions.upsert({
      where: { endpoint: input.endpoint },
      update: {
        userId: input.userId ?? null,
        matchId: input.matchId,
        p256dh: input.p256dh,
        auth: input.auth,
      },
      create: {
        userId: input.userId ?? null,
        matchId: input.matchId,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
      },
    });
  }

  async deleteByEndpoint(endpoint: string): Promise<void> {
    await this.prisma.pushSubscriptions.deleteMany({ where: { endpoint } });
  }

  async listByMatch(matchId: string): Promise<PushSubscriptionEntity[]> {
    return this.prisma.pushSubscriptions.findMany({
      where: {
        OR: [{ matchId }, { matchId: 'all' }],
      },
    });
  }
}
