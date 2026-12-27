import { randomUUID } from 'node:crypto';
import type {
  IPushSubscriptionRepository,
  PushSubscriptionEntity,
  UpsertPushSubscriptionInput,
} from '../../../domain/repositories/IPushSubscriptionRepository';

/**
 * In-memory push subscription store for unit and integration tests.
 */
export class InMemoryPushSubscriptionRepository implements IPushSubscriptionRepository {
  private readonly subscriptions = new Map<string, PushSubscriptionEntity>();

  async upsertSubscription(input: UpsertPushSubscriptionInput): Promise<PushSubscriptionEntity> {
    const existing = this.subscriptions.get(input.endpoint);
    const now = new Date();
    const entity: PushSubscriptionEntity = {
      id: existing?.id ?? randomUUID(),
      userId: input.userId ?? null,
      matchId: input.matchId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.subscriptions.set(input.endpoint, entity);
    return { ...entity };
  }

  async deleteByEndpoint(endpoint: string): Promise<void> {
    this.subscriptions.delete(endpoint);
  }

  async listByMatch(matchId: string): Promise<PushSubscriptionEntity[]> {
    return Array.from(this.subscriptions.values())
      .filter((s) => s.matchId === matchId || s.matchId === 'all')
      .map((s) => ({ ...s }));
  }
}
