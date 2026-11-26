export type AppError =
  | {
      readonly kind: 'network';
      readonly messageKey: string;
      readonly retryable: true;
    }
  | {
      readonly kind: 'timeout';
      readonly messageKey: string;
      readonly retryable: true;
    }
  | {
      readonly kind: 'aborted';
      readonly messageKey: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'rateLimited';
      readonly messageKey: string;
      readonly retryAfterSeconds: number | null;
      readonly retryable: true;
    }
  | {
      readonly kind: 'unauthorized';
      readonly messageKey: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'reauthRequired';
      readonly messageKey: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'notFound';
      readonly messageKey: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'conflict';
      readonly messageKey: string;
      readonly field: string;
      readonly serverRevision: number;
      readonly retryable: false;
    }
  | {
      readonly kind: 'validation';
      readonly messageKey: string;
      readonly field: string | null;
      readonly retryable: false;
    }
  | {
      readonly kind: 'providerDisabled';
      readonly messageKey: string;
      readonly provider: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'unsupportedOperation';
      readonly messageKey: string;
      readonly provider: string;
      readonly operation: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'storage';
      readonly messageKey: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'unknown';
      readonly messageKey: string;
      readonly retryable: boolean;
    };

export function createAppError(error: AppError): AppError {
  return error;
}

export function isRetryableAppError(error: AppError): boolean {
  return error.retryable;
}
