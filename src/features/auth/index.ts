export {
  AGE_POLICY_STORAGE_KEY,
  INITIAL_AGE_POLICY_STATE,
  calculateAge,
  isAdultAge,
  parseBirthDateIso,
  resolveEffectiveSafeMode,
  useAgePolicyStore,
  useEffectiveSafeMode,
  type AgePolicyStoreData,
  type AgePolicyStoreState,
  type PersistedAgePolicyPreferences,
  type ResolveEffectiveSafeModeInput,
} from './age-policy';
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
  type AgePolicySnapshot,
  type AuthActionResult,
  type AuthBootstrapResult,
  type AuthRepository,
  type AuthSession,
  type AuthStateChangeEvent,
  type OAuthProviderId,
  type SignInInput,
  type SignInWithOAuthInput,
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
  executeSignInWithOAuth,
  executeSignOut,
  getDefaultAuthRepository,
  hydrateAccountAgePolicy,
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
export { BirthDateGateModal, type BirthDateGateModalProps } from './birth-date-gate-modal';
export { SignInScreen, type SignInScreenProps } from './sign-in-screen';
export { SignUpScreen, type SignUpScreenProps } from './sign-up-screen';
export { AuthCallbackScreen, type AuthCallbackScreenProps } from './callback-screen';
export { ResetPasswordScreen, type ResetPasswordScreenProps } from './reset-password-screen';
