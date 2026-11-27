import type { CatalogProviderId } from './types.ts';

export type CircuitState = 'closed' | 'open' | 'halfOpen';

export interface CircuitBreakerConfig {
  readonly failureThreshold: number;
  readonly cooldownMs: number;
}

interface ProviderCircuitRecord {
  state: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number;
}

export class ProviderCircuitBreaker {
  private readonly config: CircuitBreakerConfig;
  private readonly nowProvider: () => number;
  private readonly circuits = new Map<CatalogProviderId, ProviderCircuitRecord>();

  constructor(
    config: CircuitBreakerConfig = {
      failureThreshold: 5,
      cooldownMs: 30000,
    },
    nowProvider: () => number = () => Date.now(),
  ) {
    this.config = config;
    this.nowProvider = nowProvider;
  }

  public getState(provider: CatalogProviderId): CircuitState {
    const record = this.circuits.get(provider);
    if (record === undefined) {
      return 'closed';
    }
    if (record.state === 'open') {
      const elapsed = this.nowProvider() - record.openedAtMs;
      if (elapsed >= this.config.cooldownMs) {
        record.state = 'halfOpen';
      }
    }
    return record.state;
  }

  public canExecute(provider: CatalogProviderId): boolean {
    const state = this.getState(provider);
    return state === 'closed' || state === 'halfOpen';
  }

  public recordSuccess(provider: CatalogProviderId): void {
    this.circuits.set(provider, {
      state: 'closed',
      consecutiveFailures: 0,
      openedAtMs: 0,
    });
  }

  public recordFailure(provider: CatalogProviderId): void {
    const now = this.nowProvider();
    const existing = this.circuits.get(provider);
    const nextFailures = (existing?.consecutiveFailures ?? 0) + 1;
    if (existing?.state === 'halfOpen' || nextFailures >= this.config.failureThreshold) {
      this.circuits.set(provider, {
        state: 'open',
        consecutiveFailures: nextFailures,
        openedAtMs: now,
      });
      return;
    }
    this.circuits.set(provider, {
      state: 'closed',
      consecutiveFailures: nextFailures,
      openedAtMs: 0,
    });
  }

  public reset(provider?: CatalogProviderId): void {
    if (provider === undefined) {
      this.circuits.clear();
      return;
    }
    this.circuits.delete(provider);
  }
}
