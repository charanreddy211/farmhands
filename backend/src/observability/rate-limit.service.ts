import { Injectable } from '@nestjs/common';

type RateBucket = { count: number; resetAt: number };
export type RateLimitResult = { allowed: boolean; limit: number; remaining: number; resetAt: number };

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, RateBucket>();

  consume(key: string, limit: number, windowSeconds: number, now = Date.now()): RateLimitResult {
    const windowMs = Math.max(1, windowSeconds) * 1000;
    const existing = this.buckets.get(key);
    const bucket = !existing || existing.resetAt <= now
      ? { count: 0, resetAt: now + windowMs }
      : existing;
    bucket.count += 1;
    this.buckets.set(key, bucket);
    if (this.buckets.size > 10_000) this.prune(now);
    return {
      allowed: bucket.count <= limit,
      limit,
      remaining: Math.max(0, limit - bucket.count),
      resetAt: Math.ceil(bucket.resetAt / 1000),
    };
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
