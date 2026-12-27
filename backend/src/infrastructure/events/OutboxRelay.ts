import { randomUUID } from 'node:crypto';
import type { DomainEventMap, DomainEventName } from '../../domain/events/DomainEvents';
import type { IOutboxRepository } from '../../domain/repositories/IMatchRepository';
import { getLogger } from '../observability/logger';
import type { EventBus } from './EventBus';

export interface OutboxRelayOptions {
  workerId?: string;
  leaseMs?: number;
}

/**
 * Relays durably persisted OutboxEvents to EventBus handlers with replica-safe leases/SKIP LOCKED claims.
 */
export class OutboxRelay {
  private draining = false;
  private readonly workerId: string;
  private readonly leaseMs: number;

  constructor(
    private readonly outboxRepo: IOutboxRepository,
    private readonly eventBus: EventBus,
    options: OutboxRelayOptions = {},
  ) {
    this.workerId = options.workerId ?? `outbox-${randomUUID()}`;
    this.leaseMs = options.leaseMs ?? 30000;
  }

  async drainOnce(limit = 50): Promise<number> {
    if (this.draining) return 0;
    this.draining = true;

    let processed = 0;
    try {
      const pending = this.outboxRepo.claimPendingOutboxEvents
        ? await this.outboxRepo.claimPendingOutboxEvents(this.workerId, limit, this.leaseMs)
        : await this.outboxRepo.listPendingOutboxEvents(limit);

      for (const record of pending) {
        try {
          const eventName = record.eventName as DomainEventName;
          await this.eventBus.dispatchLocalStrict(
            eventName,
            record.payload as unknown as DomainEventMap[typeof eventName],
          );
          await this.outboxRepo.markOutboxProcessed(record.id);
          processed += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Outbox dispatch failure';
          getLogger().warn(
            {
              outboxId: record.id,
              workerId: this.workerId,
              eventName: record.eventName,
              attempts: record.attempts + 1,
              err: message,
            },
            'Outbox event dispatch failed; releasing lease for retry',
          );
          await this.outboxRepo.markOutboxFailed(record.id, message);
        }
      }
      return processed;
    } finally {
      this.draining = false;
    }
  }
}
