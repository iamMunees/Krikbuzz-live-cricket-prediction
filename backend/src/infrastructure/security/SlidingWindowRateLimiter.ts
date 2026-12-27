import type Redis from 'ioredis';

/**
 * Sliding-window rate limiter supporting Redis sorted sets with in-memory fallback.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly redisOrGetter?: Redis | null | (() => Redis | null),
  ) {}

  private getReadyRedis(): Redis | null {
    const client =
      typeof this.redisOrGetter === 'function' ? this.redisOrGetter() : this.redisOrGetter;
    return client && client.status === 'ready' ? client : null;
  }

  async consume(key: string): Promise<{ allowed: boolean; remaining: number }> {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const redis = this.getReadyRedis();

    if (redis) {
      const redisKey = `ratelimit:${key}`;
      const member = `${now}-${Math.random()}`;
      const multi = redis.multi();
      multi.zremrangebyscore(redisKey, 0, cutoff);
      multi.zcard(redisKey);
      multi.zadd(redisKey, now, member);
      multi.pexpire(redisKey, this.windowMs);
      const results = await multi.exec();
      const currentCount = Number(results?.[1]?.[1] ?? 0);
      if (currentCount >= this.maxRequests) {
        await redis.zrem(redisKey, member);
        return { allowed: false, remaining: 0 };
      }
      return { allowed: true, remaining: Math.max(0, this.maxRequests - currentCount - 1) };
    }

    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (timestamps.length >= this.maxRequests) {
      this.buckets.set(key, timestamps);
      return { allowed: false, remaining: 0 };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, remaining: this.maxRequests - timestamps.length };
  }
}
