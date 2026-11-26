export {
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_SHOWCASE_ITEMS,
  profileVisibilitySchema,
  type OwnerProfileRecord,
  type ProfilePreviewContext,
  type ProfileUpdateContext,
  type ProfileUpdateInput,
  type ProfileUpdateResult,
  type ProfileVisibility,
  type PublicProfileLookupResult,
  type ShowcaseCandidate,
} from './types';
export {
  RESERVED_HANDLES,
  normalizeHandle,
  validateHandle,
  type HandleValidationReason,
  type HandleValidationResult,
  type ValidateHandleOptions,
} from './handle-validation';
export {
  isCandidateEligibleForShowcase,
  sanitizePublicProfile,
  selectPermittedShowcaseItems,
  type ProfileRepository,
  type SanitizePublicProfileInput,
} from './repository';
export {
  InMemoryProfileRepository,
  SupabaseProfileRepository,
  createDefaultProfileRepository,
} from './profile-repository';
export {
  ProfileRepositoryProvider,
  buildCanonicalProfileUrl,
  copyProfileUrl,
  getDefaultProfileRepository,
  setDefaultProfileRepository,
  shareProfileUrl,
  useProfile,
  useProfileRepository,
  usePublicProfile,
  type ProfileRepositoryProviderProps,
  type ShareProfileUrlInput,
  type UseProfileOptions,
  type UseProfileResult,
  type UsePublicProfileResult,
} from './use-profile';
export { ShowcaseEditorModal, type ShowcaseEditorModalProps } from './showcase-editor-modal';
export { ProfileScreen, type ProfileScreenProps } from './profile-screen';
export { StatisticsScreen, type StatisticsScreenProps } from './statistics-screen';
export { PublicProfileScreen, type PublicProfileScreenProps } from './public-profile-screen';
