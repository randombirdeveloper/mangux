import type { CatalogProviderId } from './types.ts';

export type RateLimitLane = 'live' | 'background';

export interface RateLimitBudgetConfig {
  readonly liveMaxRequests: number;
  readonly backgroundMaxRequests: number;
  readonly windowMs: number;
}

interface LaneState {
  windowStartMs: number;
  count: number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number | null;
  readonly remaining: number;
}

export class ProviderRateLimiter {
  private readonly config: RateLimitBudgetConfig;
  private readonly nowProvider: () => number;
  private readonly states = new Map<string, LaneState>();
  private readonly blockedUntilMs = new Map<CatalogProviderId, number>();

  constructor(
    config: RateLimitBudgetConfig = {
      liveMaxRequests: 30,
      backgroundMaxRequests: 15,
      windowMs: 10000,
    },
    nowProvider: () => number = () => Date.now(),
  ) {
    this.config = config;
    this.nowProvider = nowProvider;
  }

  public tryConsume(
    provider: CatalogProviderId,
    lane: RateLimitLane,
    cost: number = 1,
  ): RateLimitDecision {
    const now = this.nowProvider();
    const blockedUntil = this.blockedUntilMs.get(provider);
    if (blockedUntil !== undefined && now < blockedUntil) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
        remaining: 0,
      };
    }

    const limit =
      lane === 'live' ? this.config.liveMaxRequests : this.config.backgroundMaxRequests;
    const key = `${provider}:${lane}`;
    const existing = this.states.get(key);

    if (existing === undefined || now - existing.windowStartMs >= this.config.windowMs) {
      if (cost > limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(this.config.windowMs / 1000)),
          remaining: 0,
        };
      }
      this.states.set(key, { windowStartMs: now, count: cost });
      return {
        allowed: true,
        retryAfterSeconds: null,
        remaining: Math.max(0, limit - cost),
      };
    }

    if (existing.count + cost > limit) {
      const resetMs = existing.windowStartMs + this.config.windowMs - now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
        remaining: 0,
      };
    }

    existing.count += cost;
    return {
      allowed: true,
      retryAfterSeconds: null,
      remaining: Math.max(0, limit - existing.count),
    };
  }

  public applyRetryAfter(provider: CatalogProviderId, retryAfterSeconds: number): void {
    const now = this.nowProvider();
    const clampedSeconds = Math.max(1, Math.min(3600, Math.ceil(retryAfterSeconds)));
    const nextUntil = now + clampedSeconds * 1000;
    const prevUntil = this.blockedUntilMs.get(provider) ?? 0;
    if (nextUntil > prevUntil) {
      this.blockedUntilMs.set(provider, nextUntil);
    }
  }

  public reset(provider?: CatalogProviderId): void {
    if (provider === undefined) {
      this.states.clear();
      this.blockedUntilMs.clear();
      return;
    }
    this.states.delete(`${provider}:live`);
    this.states.delete(`${provider}:background`);
    this.blockedUntilMs.delete(provider);
  }
}
