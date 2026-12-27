import type { DomainEventMap, DomainEventName } from '../../domain/events/DomainEvents';
import { getLogger } from '../observability/logger';

export type EventHandler<K extends DomainEventName> = (
  payload: DomainEventMap[K],
) => void | Promise<void>;

export type ExternalEventPublisher = <K extends DomainEventName>(
  event: K,
  payload: DomainEventMap[K],
) => Promise<void>;

const FANOUT_EVENTS = new Set<DomainEventName>([
  'BallCreated',
  'MatchRestarted',
  'CommentaryGenerated',
  'LeaderboardUpdated',
  'ChatBroadcast',
  'InningsSummaryGenerated',
  'PredictionDistributionUpdated',
]);

/**
 * In-process typed EventBus isolating subscriber failures and separating local worker handlers
 * from cross-instance Pub/Sub fan-out handlers (WebSocket broadcast & cache invalidation).
 */
export class EventBus {
  private readonly localHandlers = new Map<DomainEventName, Set<EventHandler<DomainEventName>>>();
  private readonly fanoutHandlers = new Map<DomainEventName, Set<EventHandler<DomainEventName>>>();
  private externalPublisher: ExternalEventPublisher | null = null;

  subscribe<K extends DomainEventName>(event: K, handler: EventHandler<K>): () => void {
    return this.addHandler(this.localHandlers, event, handler);
  }

  /**
   * Registers a fan-out handler executed both locally on publish and on remote Redis Pub/Sub events.
   * Use exclusively for idempotent WebSocket notifications and local cache invalidation.
   */
  subscribeFanout<K extends DomainEventName>(event: K, handler: EventHandler<K>): () => void {
    return this.addHandler(this.fanoutHandlers, event, handler);
  }

  private addHandler<K extends DomainEventName>(
    map: Map<DomainEventName, Set<EventHandler<DomainEventName>>>,
    event: K,
    handler: EventHandler<K>,
  ): () => void {
    const existing = map.get(event) ?? new Set();
    existing.add(handler as EventHandler<DomainEventName>);
    map.set(event, existing);

    return () => {
      existing.delete(handler as EventHandler<DomainEventName>);
    };
  }

  /**
   * Registers a distributed event bridge (e.g., Redis Pub/Sub) for cross-instance fan-out.
   */
  setExternalPublisher(publisher: ExternalEventPublisher | null): void {
    this.externalPublisher = publisher;
  }

  /**
   * Dispatches an event to local + fanout subscribers and forwards fanout-safe events to Redis.
   */
  async publish<K extends DomainEventName>(event: K, payload: DomainEventMap[K]): Promise<void> {
    await this.dispatchLocal(event, payload);

    if (this.externalPublisher && FANOUT_EVENTS.has(event)) {
      try {
        await this.externalPublisher(event, payload);
      } catch (err) {
        getLogger().error({ err, event }, 'External event publisher failed');
      }
    }
  }

  /**
   * Dispatches an event to all local process subscribers (local workers + fanout channels).
   */
  async dispatchLocal<K extends DomainEventName>(
    event: K,
    payload: DomainEventMap[K],
  ): Promise<void> {
    await this.invokeListeners(this.localHandlers.get(event), event, payload);
    await this.invokeListeners(this.fanoutHandlers.get(event), event, payload);
  }

  /**
   * Strict local dispatch used by OutboxRelay so handler errors propagate and trigger outbox retry.
   */
  async dispatchLocalStrict<K extends DomainEventName>(
    event: K,
    payload: DomainEventMap[K],
  ): Promise<void> {
    const local = this.localHandlers.get(event);
    if (local) {
      for (const listener of local) {
        await listener(payload);
      }
    }
    await this.invokeListeners(this.fanoutHandlers.get(event), event, payload);

    if (this.externalPublisher && FANOUT_EVENTS.has(event)) {
      await this.externalPublisher(event, payload);
    }
  }

  /**
   * Dispatches a remotely bridged event exclusively to fanout handlers so replicas broadcast
   * WebSocket updates and clear caches without duplicating DB mutations or AI worker jobs.
   */
  async dispatchRemote<K extends DomainEventName>(
    event: K,
    payload: DomainEventMap[K],
  ): Promise<void> {
    await this.invokeListeners(this.fanoutHandlers.get(event), event, payload);
  }

  private async invokeListeners<K extends DomainEventName>(
    listeners: Set<EventHandler<DomainEventName>> | undefined,
    event: K,
    payload: DomainEventMap[K],
  ): Promise<void> {
    if (!listeners || listeners.size === 0) return;

    const logger = getLogger();
    await Promise.all(
      Array.from(listeners).map(async (listener) => {
        try {
          await listener(payload);
        } catch (err) {
          logger.error({ err, event }, 'Domain event subscriber failed');
        }
      }),
    );
  }
}
