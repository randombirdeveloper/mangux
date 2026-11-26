import { QueryClient } from '@tanstack/react-query';

import type { AppError } from '@/types';

const DEFAULT_STALE_TIME_MS = 60_000;
const DEFAULT_GC_TIME_MS = 5 * 60_000;
const MAX_RETRY_COUNT = 2;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasRetryableFlag(value: unknown): value is Pick<AppError, 'retryable' | 'kind'> {
  return (
    isRecord(value) &&
    typeof value.retryable === 'boolean' &&
    typeof value.kind === 'string'
  );
}

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRY_COUNT) {
    return false;
  }
  if (hasRetryableFlag(error)) {
    return error.retryable;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }
  return true;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        gcTime: DEFAULT_GC_TIME_MS,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export const appQueryClient: QueryClient = createAppQueryClient();

export async function clearScopedQueryCache(
  queryClient: QueryClient = appQueryClient,
): Promise<void> {
  await queryClient.cancelQueries();
  queryClient.clear();
}
