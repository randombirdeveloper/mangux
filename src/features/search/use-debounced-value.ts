import { useCallback, useEffect, useRef, useState } from 'react';

export const DEFAULT_SEARCH_DEBOUNCE_MS = 300;

export interface DebouncedValueResult<T> {
  readonly debouncedValue: T;
  readonly isPending: boolean;
  readonly flush: (overrideValue?: T) => void;
  readonly cancel: () => void;
}

export function useDebouncedValue<T>(
  value: T,
  delayMs: number = DEFAULT_SEARCH_DEBOUNCE_MS,
): DebouncedValueResult<T> {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  const [isPending, setIsPending] = useState<boolean>(false);
  const latestValueRef = useRef<T>(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  latestValueRef.current = value;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    clearTimer();
    setIsPending(false);
  }, [clearTimer]);

  const flush = useCallback(
    (overrideValue?: T) => {
      clearTimer();
      const nextValue = overrideValue !== undefined ? overrideValue : latestValueRef.current;
      setDebouncedValue(nextValue);
      setIsPending(false);
    },
    [clearTimer],
  );

  useEffect(() => {
    if (Object.is(value, debouncedValue)) {
      clearTimer();
      setIsPending(false);
      return;
    }
    if (delayMs <= 0) {
      clearTimer();
      setDebouncedValue(value);
      setIsPending(false);
      return;
    }
    setIsPending(true);
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setDebouncedValue(latestValueRef.current);
      setIsPending(false);
    }, delayMs);

    return () => {
      clearTimer();
    };
  }, [value, delayMs, debouncedValue, clearTimer]);

  return {
    debouncedValue,
    isPending,
    flush,
    cancel,
  };
}
