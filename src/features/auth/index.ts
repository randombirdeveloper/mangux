export {
  INITIAL_AUTH_STATE,
  resolveScopeIdForUser,
  useAuthStore,
  type AuthStoreState,
} from './store';
export {
  CallbackDeduplicator,
  authCallbackParamsSchema,
  authCallbackTypeSchema,
  extractRawCallbackParamsFromUrl,
  parseAuthCallbackParams,
  parseAuthCallbackUrl,
  sanitizeInternalReturnRoute,
  type AuthCallbackRecoveryAction,
  type AuthCallbackType,
  type DeduplicatedCallbackRun,
  type ParseAuthCallbackResult,
  type ParsedAuthCallback,
  type RawAuthCallbackParams,
} from './callback';
export {
  classifyAuthError,
  type AuthActionResult,
  type AuthBootstrapResult,
  type AuthRepository,
  type AuthSession,
  type AuthStateChangeEvent,
  type SignInInput,
  type SignUpInput,
  type SignUpOutcome,
  type VerifyCallbackInput,
  type VerifyCallbackOutcome,
} from './repository';
export {
  LocalPrototypeAuthRepository,
  SupabaseAuthRepository,
  createDefaultAuthRepository,
  type LocalPrototypeAccount,
  type LocalPrototypeAuthRepositoryOptions,
  type SupabaseAuthRepositoryOptions,
} from './supabase-auth-repository';
export {
  AuthRepositoryProvider,
  checkGuestHasLocalRecords,
  defaultCallbackDeduplicator,
  executeAuthCallback,
  executeBootstrapAuth,
  executeSignIn,
  executeSignOut,
  getDefaultAuthRepository,
  performAccountScopeTransition,
  setDefaultAuthRepository,
  useAuth,
  useAuthLifecycle,
  useAuthRepository,
  type AccountScopeTransitionOptions,
  type AccountScopeTransitionResult,
  type AuthRepositoryProviderProps,
  type HandleCallbackOutcome,
  type UseAuthResult,
} from './use-auth';
export { GuestMergeModal, type GuestMergeModalProps } from './guest-merge-modal';
export { SignInScreen, type SignInScreenProps } from './sign-in-screen';
export { SignUpScreen, type SignUpScreenProps } from './sign-up-screen';
export { AuthCallbackScreen, type AuthCallbackScreenProps } from './callback-screen';
export { ResetPasswordScreen, type ResetPasswordScreenProps } from './reset-password-screen';
