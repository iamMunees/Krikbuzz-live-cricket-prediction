import type Redis from 'ioredis';

export interface IJwtBlacklist {
  revoke(jti: string, ttlSeconds: number): Promise<void>;
  isRevoked(jti: string): Promise<boolean>;
}

/**
 * Stores revoked JWT IDs in Redis when available, falling back to an in-memory TTL map.
 */
export class JwtBlacklistStore implements IJwtBlacklist {
  private readonly memory = new Map<string, number>();

  constructor(private readonly redisOrGetter?: Redis | null | (() => Redis | null)) {}

  private getReadyRedis(): Redis | null {
    const client =
      typeof this.redisOrGetter === 'function' ? this.redisOrGetter() : this.redisOrGetter;
    return client && client.status === 'ready' ? client : null;
  }

  async revoke(jti: string, ttlSeconds: number): Promise<void> {
    const safeTtl = Math.max(1, Math.ceil(ttlSeconds));
    const redis = this.getReadyRedis();
    if (redis) {
      await redis.set(`jwt:blacklist:${jti}`, '1', 'EX', safeTtl);
      return;
    }
    this.memory.set(jti, Date.now() + safeTtl * 1000);
  }

  async isRevoked(jti: string): Promise<boolean> {
    const redis = this.getReadyRedis();
    if (redis) {
      const value = await redis.get(`jwt:blacklist:${jti}`);
      return value === '1';
    }
    const expiresAt = this.memory.get(jti);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.memory.delete(jti);
      return false;
    }
    return true;
  }
}
