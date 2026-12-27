export interface PushSubscriptionEntity {
  id: string;
  userId: string | null;
  matchId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertPushSubscriptionInput {
  userId?: string | null;
  matchId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface IPushSubscriptionRepository {
  upsertSubscription(input: UpsertPushSubscriptionInput): Promise<PushSubscriptionEntity>;
  deleteByEndpoint(endpoint: string): Promise<void>;
  listByMatch(matchId: string): Promise<PushSubscriptionEntity[]>;
}
