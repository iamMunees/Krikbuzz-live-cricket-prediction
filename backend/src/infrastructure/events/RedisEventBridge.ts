import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { DomainEventMap, DomainEventName } from '../../domain/events/DomainEvents';
import { getLogger } from '../observability/logger';
import type { EventBus } from './EventBus';

interface RedisEnvelope {
  originId: string;
  event: DomainEventName;
  payload: unknown;
}

const CHANNEL = 'livecricket:domain-events';

/**
 * Bridges domain events across backend instances via Redis Pub/Sub and supplies distributed locks.
 */
export class RedisEventBridge {
  private readonly instanceId = randomUUID();
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  private connectedBus: EventBus | null = null;

  constructor(
    private readonly redisUrl?: string,
    private readonly options?: {
      createClient?: (role: 'pub' | 'sub') => Redis;
      multiInstanceRequired?: boolean;
    },
  ) {}

  async connect(eventBus: EventBus): Promise<boolean> {
    if (!this.redisUrl && !this.options?.createClient) return false;
    const logger = getLogger();

    try {
      const makeClient = (role: 'pub' | 'sub') =>
        this.options?.createClient
          ? this.options.createClient(role)
          : new Redis(this.redisUrl!, {
              maxRetriesPerRequest: 2,
              lazyConnect: true,
              retryStrategy: (times) => Math.min(times * 250, 3000),
            });

      this.pubClient = makeClient('pub');
      this.subClient = makeClient('sub');
      this.connectedBus = eventBus;

      this.pubClient.on('error', (err) => {
        logger.warn({ err: err.message }, 'Redis publisher connection warning');
      });
      this.subClient.on('error', (err) => {
        logger.warn({ err: err.message }, 'Redis subscriber connection warning');
      });

      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
      await this.subClient.subscribe(CHANNEL);

      this.subClient.on('message', (_channel, raw) => {
        try {
          const parsed = JSON.parse(raw) as RedisEnvelope;
          if (parsed.originId === this.instanceId) return;
          void eventBus.dispatchRemote(
            parsed.event,
            parsed.payload as DomainEventMap[typeof parsed.event],
          );
        } catch (err) {
          logger.warn({ err }, 'Failed to parse Redis Pub/Sub event');
        }
      });

      eventBus.setExternalPublisher(async (event, payload) => {
        if (this.pubClient && this.pubClient.status === 'ready') {
          const envelope: RedisEnvelope = {
            originId: this.instanceId,
            event,
            payload,
          };
          await this.pubClient.publish(CHANNEL, JSON.stringify(envelope));
        }
      });

      logger.info('Connected Redis Pub/Sub bridge');
      return true;
    } catch (err) {
      logger.warn({ err }, 'Redis unavailable; continuing in single-instance mode');
      await this.disconnect();
      return false;
    }
  }

  getClient(): Redis | null {
    return this.pubClient;
  }

  getHealthStatus(): 'connected' | 'disconnected' | 'disabled' {
    if (!this.redisUrl && !this.options?.createClient) return 'disabled';
    return this.pubClient?.status === 'ready' ? 'connected' : 'disconnected';
  }

  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    if (!this.pubClient || this.pubClient.status !== 'ready') {
      // Fail closed when multiple replicas require distributed leader election.
      return !this.options?.multiInstanceRequired;
    }
    try {
      const result = await this.pubClient.set(key, this.instanceId, 'PX', ttlMs, 'NX');
      return result === 'OK';
    } catch {
      return !this.options?.multiInstanceRequired;
    }
  }

  async disconnect(): Promise<void> {
    this.connectedBus?.setExternalPublisher(null);
    this.connectedBus = null;
    try {
      if (this.subClient) {
        await this.subClient.quit();
        this.subClient = null;
      }
      if (this.pubClient) {
        await this.pubClient.quit();
        this.pubClient = null;
      }
    } catch {
      this.subClient?.disconnect();
      this.pubClient?.disconnect();
      this.subClient = null;
      this.pubClient = null;
    }
  }
}
