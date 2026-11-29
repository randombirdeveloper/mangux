import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  ErrorBanner,
  IconButton,
  ScrimGradient,
  SectionHeader,
  SegmentedControl,
  Sheet,
  Skeleton,
  Switch,
  SymbolBlock,
  TextInput,
  useResponsiveLayout,
} from '@/components/ui';
import { formatDurationMinutes, formatLocalizedNumber } from '@/i18n';
import { useTierLists, type TierBoardKind } from '@/features/tier-lists/core';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { isPressableHovered, useTheme } from '@/theme';
import type { PublicProfileSummary, UiLanguage } from '@/types';

import { normalizeHandle, validateHandle } from './handle-validation';
import { PublicProfileView } from './public-profile-view';
import { ShowcaseEditorModal } from './showcase-editor-modal';
import {
  MAX_PINNED_TIER_BOARDS,
  type ProfileUpdateInput,
  type ProfileVisibility,
} from './types';
import { buildCanonicalProfileUrl, useProfile } from './use-profile';

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return 'M';
  }
  const first = parts[0]?.[0] ?? 'M';
  const second = parts.length > 1 ? (parts[1]?.[0] ?? '') : '';
  return `${first}${second}`.toUpperCase();
}

export interface ProfileScreenProps {
  readonly isOnline?: boolean;
  readonly onNavigateSignIn?: () => void;
  readonly onNavigateStatistics?: () => void;
  readonly onNavigateSettings?: () => void;
  readonly onOpenMedia?: (mediaId: string) => void;
  readonly onOpenPublicTierBoard?: (kind: TierBoardKind, shareId: string) => void;
}

export function ProfileScreen({
  isOnline = true,
  onNavigateSignIn,
  onNavigateStatistics,
  onNavigateSettings,
  onOpenMedia,
  onOpenPublicTierBoard,
}: ProfileScreenProps): ReactElement {
  const { t, i18n } = useTranslation([
    'profile',
    'stats',
    'common',
    'errors',
    'legal',
    'tierLists',
  ]);
  const { colors, spacing, typography, highContrast, reduceMotion, textScaleMultiplier } = useTheme();
  const layout = useResponsiveLayout(textScaleMultiplier);
  const metricTypography = {
    fontSize: typography.title.fontSize,
    lineHeight: typography.title.lineHeight,
  };
  const stackMetrics = layout.windowWidth < 360 || textScaleMultiplier > 1;
  const locale = resolveUiLocale(i18n.language);

  const {
    isAuthenticated,
    activeScopeId,
    profile,
    stats,
    eligibleShowcaseCandidates,
    synchronizedShowcaseMediaIds,
    pinnedTierBoardIds,
    canonicalUrl,
    isLoading,
    isSaving,
    error,
    saveProfile,
    setProfileTierPins,
    buildPreview,
    copyUrl,
    shareUrl,
    clearError,
  } = useProfile({ isOnline });

  const { boards: tierBoards } = useTierLists(activeScopeId, { enabled: isAuthenticated });

  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [handleDraft, setHandleDraft] = useState('');
  const [bioDraft, setBioDraft] = useState('');
  const [visibilityDraft, setVisibilityDraft] = useState<ProfileVisibility>('private');
  const [showStatsDraft, setShowStatsDraft] = useState(true);
  const [showShowcaseDraft, setShowShowcaseDraft] = useState(true);
  const [showcaseIdsDraft, setShowcaseIdsDraft] = useState<readonly string[]>([]);

  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [showcaseModalOpen, setShowcaseModalOpen] = useState(false);
  const [pinsSheetOpen, setPinsSheetOpen] = useState(false);
  const [pinsDraft, setPinsDraft] = useState<readonly string[]>([]);
  const [previewSheetOpen, setPreviewSheetOpen] = useState(false);
  const [previewModel, setPreviewModel] = useState<PublicProfileSummary | null>(null);

  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [heroArtError, setHeroArtError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setAvatarError(false);
  }, [profile?.publicAvatarUrl]);

  useEffect(() => {
    if (profile !== null) {
      setDisplayNameDraft(profile.displayName);
      setHandleDraft(profile.handle);
      setBioDraft(profile.bio ?? '');
      setVisibilityDraft(profile.visibility);
      setShowStatsDraft(profile.showStats);
      setShowShowcaseDraft(profile.showShowcase);
      setShowcaseIdsDraft(synchronizedShowcaseMediaIds);
    }
  }, [profile, synchronizedShowcaseMediaIds]);

  const currentDraftInput = useMemo<ProfileUpdateInput>(
    () => ({
      displayName: displayNameDraft,
      handle: handleDraft,
      bio: bioDraft.trim().length > 0 ? bioDraft : null,
      visibility: visibilityDraft,
      showStats: showStatsDraft,
      showShowcase: showShowcaseDraft,
      showcaseMediaIds: showcaseIdsDraft,
    }),
    [
      bioDraft,
      displayNameDraft,
      handleDraft,
      showShowcaseDraft,
      showStatsDraft,
      showcaseIdsDraft,
      visibilityDraft,
    ],
  );

  const showcaseItems = useMemo(() => {
    const candidateMap = new Map(
      eligibleShowcaseCandidates.map((item) => [item.mediaId, item]),
    );
    return synchronizedShowcaseMediaIds
      .map((id) => candidateMap.get(id))
      .filter((item): item is (typeof eligibleShowcaseCandidates)[number] => item !== undefined);
  }, [eligibleShowcaseCandidates, synchronizedShowcaseMediaIds]);

  const heroPosterUrl = showcaseItems[0]?.posterUrl ?? null;

  useEffect(() => {
    setHeroArtError(false);
  }, [heroPosterUrl]);

  const publishedTierBoards = useMemo(
    () => tierBoards.filter((board) => !board.isDeleted && board.publication !== null),
    [tierBoards],
  );

  const pinnedTierBoards = useMemo(() => {
    const byId = new Map(publishedTierBoards.map((board) => [board.boardId, board]));
    return pinnedTierBoardIds
      .slice(0, MAX_PINNED_TIER_BOARDS)
      .map((id) => byId.get(id))
      .filter((board): board is (typeof publishedTierBoards)[number] => board !== undefined);
  }, [pinnedTierBoardIds, publishedTierBoards]);

  const handleOpenPinsSheet = (): void => {
    setPinsDraft(pinnedTierBoardIds.slice(0, MAX_PINNED_TIER_BOARDS));
    setPinsSheetOpen(true);
  };

  const handleTogglePinDraft = (boardId: string): void => {
    setPinsDraft((prev) => {
      if (prev.includes(boardId)) {
        return prev.filter((id) => id !== boardId);
      }
      if (prev.length >= MAX_PINNED_TIER_BOARDS) {
        return prev;
      }
      return [...prev, boardId];
    });
  };

  const handleSaveTierPins = async (): Promise<void> => {
    clearError();
    const res = await setProfileTierPins(pinsDraft);
    if (res.ok) {
      setPinsSheetOpen(false);
      setSaveFeedback(t('tierLists:integration.pinnedToProfile'));
    }
  };

  const handleOpenPreview = (): void => {
    const built = buildPreview(currentDraftInput);
    setPreviewModel(built);
    setPreviewSheetOpen(true);
  };

  const handleSaveProfile = async (): Promise<void> => {
    clearError();
    setSaveFeedback(null);

    if (displayNameDraft.trim().length === 0) {
      setDisplayNameError(t('profile:validation.displayNameRequired'));
      return;
    }
    setDisplayNameError(null);

    const handleCheck = validateHandle(handleDraft, {
      currentNormalizedHandle: profile?.normalizedHandle ?? null,
    });
    if (!handleCheck.valid) {
      if (handleCheck.reason === 'required') {
        setHandleError(t('profile:validation.handleRequired'));
      } else if (handleCheck.reason === 'reserved') {
        setHandleError(t('profile:validation.handleReserved'));
      } else if (handleCheck.reason === 'taken' || handleCheck.reason === 'retired') {
        setHandleError(t('profile:validation.handleTaken'));
      } else {
        setHandleError(t('profile:validation.handleInvalid'));
      }
      return;
    }
    setHandleError(null);

    const result = await saveProfile(currentDraftInput);
    if (result.ok) {
      setSaveFeedback(t('profile:edit.saveSuccess'));
      setEditSheetOpen(false);
    }
  };

  const handleSaveShowcase = async (nextIds: readonly string[]): Promise<void> => {
    setShowcaseIdsDraft(nextIds);
    if (profile === null) {
      return;
    }
    await saveProfile({
      displayName: profile.displayName,
      handle: profile.handle,
      bio: profile.bio,
      visibility: profile.visibility,
      showStats: profile.showStats,
      showShowcase: profile.showShowcase,
      showcaseMediaIds: nextIds,
    });
  };

  const handleCopyUrl = async (): Promise<void> => {
    const url = await copyUrl();
    if (url !== null) {
      setCopiedFeedback(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedFeedback(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleShareUrl = async (): Promise<void> => {
    if (profile === null || canonicalUrl === null) {
      return;
    }
    await shareUrl(
      t('profile:share.title'),
      t('profile:share.message', {
        displayName: profile.displayName,
        handle: profile.handle,
        url: canonicalUrl,
      }),
    );
  };

  const settingsButton =
    onNavigateSettings !== undefined ? (
      <IconButton
        iconName="settings-outline"
        onPress={onNavigateSettings}
        accessibilityLabel={t('common:a11y.openSettings')}
        testID="profile-open-settings"
      />
    ) : undefined;

  const resolvedErrorBanner =
    error !== null
      ? error.messageKey === 'profile:visibility.offlineNotice'
        ? t('profile:visibility.offlineNotice')
        : error.messageKey === 'profile:validation.handleReserved'
          ? t('profile:validation.handleReserved')
          : error.messageKey === 'profile:validation.handleTaken'
            ? t('profile:validation.handleTaken')
            : error.messageKey === 'profile:validation.handleInvalid'
              ? t('profile:validation.handleInvalid')
              : error.kind === 'network'
                ? t('errors:network')
                : t('errors:saveFailed')
      : null;

  const draftPreviewUrl = buildCanonicalProfileUrl(
    normalizeHandle(handleDraft).length >= 3 ? handleDraft : (profile?.handle ?? 'handle'),
  );

  const metricCardStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: highContrast ? colors.border : colors.borderSubtle,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: 15,
    paddingHorizontal: 11,
    paddingVertical: 10,
    minHeight: 75,
  };

  const visibilityOptions: readonly { readonly value: ProfileVisibility; readonly label: string }[] =
    [
      { value: 'private', label: t('common:badges.private') },
      { value: 'public', label: t('common:badges.public') },
    ];

  const renderAvatar = (
    displayName: string,
    avatarUrl: string | null,
  ): ReactElement => {
    if (avatarUrl !== null && avatarUrl.length > 0 && !avatarError) {
      return (
        <View
          style={[
            styles.avatarBox,
            {
              backgroundColor: colors.surfaceOverlay,
              borderColor: colors.accentSoftBorder,
              borderWidth: 2,
            },
          ]}
        >
          <Image
            source={{ uri: avatarUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            onError={() => setAvatarError(true)}
            accessibilityLabel={displayName}
          />
        </View>
      );
    }

    return (
      <View
        style={[
          styles.avatarBox,
          {
            backgroundColor: colors.accentSoft,
            borderColor: colors.accentSoftBorder,
            borderWidth: 2,
          },
        ]}
      >
        <Text
          style={{
            color: colors.accentText,
            fontSize: typography.sectionTitle.fontSize,
            fontWeight: '800',
            letterSpacing: -0.6,
          }}
        >
          {getInitials(displayName)}
        </Text>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('profile:title')}
        showWordmark
        {...(settingsButton !== undefined ? { rightSlot: settingsButton } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            width: '100%',
            maxWidth: layout.maxContentWidth,
            alignSelf: 'center',
            paddingHorizontal: layout.horizontalInset,
            paddingTop: spacing.xxs,
            paddingBottom: spacing.xl,
            gap: spacing.lg,
          },
        ]}
      >
        {!isOnline ? (
          <ErrorBanner message={t('common:states.offlineNotice')} tone="warning" />
        ) : null}

        {resolvedErrorBanner !== null ? (
          <ErrorBanner
            message={resolvedErrorBanner}
            tone="danger"
            onDismiss={clearError}
            testID="profile-error-banner"
          />
        ) : null}

        {saveFeedback !== null ? (
          <ErrorBanner
            message={saveFeedback}
            tone="info"
            onDismiss={() => setSaveFeedback(null)}
            testID="profile-save-feedback"
          />
        ) : null}

        {isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="100%" height={140} radius={17} />
            <Skeleton width="100%" height={88} radius={15} />
          </View>
        ) : !isAuthenticated || profile === null ? (
          <View style={{ gap: 20 }} testID="profile-guest-view">
            <View
              style={[
                styles.guestCard,
                {
                  backgroundColor: colors.metricPanelBg,
                  borderColor: highContrast ? colors.border : colors.metricPanelBorder,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <SymbolBlock iconName="person-outline" />
              <Text
                accessibilityRole="header"
                style={{
                  color: colors.text,
                  fontSize: typography.headlineMedium.fontSize,
                  lineHeight: typography.headlineMedium.lineHeight,
                  fontWeight: '700',
                  letterSpacing: -1.1,
                  marginTop: 13,
                }}
              >
                {t('profile:guest.title')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                  marginTop: 8,
                  marginBottom: 14,
                }}
              >
                {t('profile:guest.description')}
              </Text>
              {onNavigateSignIn !== undefined ? (
                <Button
                  label={t('profile:guest.cta')}
                  onPress={onNavigateSignIn}
                  variant="primary"
                  fullWidth
                  leftSlot={<Ionicons name="log-in-outline" size={19} color={colors.onAccent} />}
                />
              ) : null}
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader
                title={t('profile:guest.localSummary')}
                actionLabel={t('stats:title')}
                {...(onNavigateStatistics !== undefined
                  ? { onAction: onNavigateStatistics }
                  : {})}
                testID="profile-open-stats"
              />
              <View style={[styles.splitRow, stackMetrics ? styles.stackedRow : undefined]}>
                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="time-outline" size={19} color={colors.accentText} />
                  <Text
                    style={[
                      styles.metricValue,
                      metricTypography,
                      { color: colors.text },
                    ]}
                  >
                    {formatDurationMinutes(stats.totalWatchMinutes, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:watchTime')}
                  </Text>
                </View>

                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="book-outline" size={19} color={colors.accentText} />
                  <Text
                    style={[
                      styles.metricValue,
                      metricTypography,
                      { color: colors.text },
                    ]}
                  >
                    {formatLocalizedNumber(stats.chaptersRead, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:chaptersRead')}
                  </Text>
                </View>
              </View>
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader title={t('profile:showcase.title')} />
              <View
                style={[
                  styles.lockedShowcaseCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                <SymbolBlock iconName="eye-outline" tone="neutral" />
                <Text
                  style={{
                    flex: 1,
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('profile:guest.showcaseLocked')}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={{ gap: 20 }} testID="profile-authenticated-view">
            <View
              style={[
                styles.profileHero,
                {
                  backgroundColor: colors.metricPanelBg,
                  borderColor: highContrast ? colors.border : colors.metricPanelBorder,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              {heroPosterUrl !== null && heroPosterUrl.length > 0 && !heroArtError ? (
                <>
                  <Image
                    source={resolveCatalogImageSource(heroPosterUrl)}
                    style={[StyleSheet.absoluteFill, { opacity: 0.42 }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    onError={() => setHeroArtError(true)}
                    accessibilityElementsHidden
                  />
                  <ScrimGradient variant="card" surfaceColor={colors.metricPanelBg} />
                </>
              ) : null}

              <View style={styles.heroTopRow}>
                {stats.pendingSyncCount > 0 ? (
                  <Badge label={t('common:states.pendingSync')} tone="warning" />
                ) : (
                  <View />
                )}
                <Badge
                  label={
                    profile.visibility === 'public'
                      ? t('common:badges.public')
                      : t('common:badges.private')
                  }
                  iconName={
                    profile.visibility === 'public' ? 'eye-outline' : 'lock-closed-outline'
                  }
                  tone={profile.visibility === 'public' ? 'overlay' : 'neutral'}
                />
              </View>

              <View style={styles.heroIdentityRow}>
                {renderAvatar(profile.displayName, profile.publicAvatarUrl)}
                <View style={styles.heroIdentityMeta}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.headlineMedium.fontSize,
                      lineHeight: typography.headlineMedium.lineHeight,
                      fontWeight: '700',
                      letterSpacing: -1.1,
                    }}
                  >
                    {profile.displayName}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {`@${profile.handle}`}
                  </Text>
                </View>
              </View>

              {profile.bio !== null && profile.bio.trim().length > 0 ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                    marginTop: 10,
                  }}
                >
                  {profile.bio}
                </Text>
              ) : null}
            </View>

            <View style={styles.splitRow}>
              <Button
                label={t('profile:edit.title')}
                onPress={() => setEditSheetOpen(true)}
                variant="primary"
                leftSlot={<Ionicons name="create-outline" size={18} color={colors.onAccent} />}
                style={styles.flexButton}
                testID="profile-edit-button"
              />
              <Button
                label={t('profile:publicViewButton')}
                onPress={handleOpenPreview}
                variant="secondary"
                leftSlot={<Ionicons name="eye-outline" size={18} color={colors.text} />}
                style={styles.flexButton}
                testID="profile-preview-button"
              />
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader
                title={t('profile:summarySection')}
                actionLabel={t('stats:title')}
                actionIconName="chevron-forward"
                {...(onNavigateStatistics !== undefined
                  ? { onAction: onNavigateStatistics }
                  : {})}
                testID="profile-open-stats"
              />
              <View style={[styles.splitRow, stackMetrics ? styles.stackedRow : undefined]}>
                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="time-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, metricTypography, { color: colors.text }]}>
                    {formatDurationMinutes(stats.totalWatchMinutes, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:watchTime')}
                  </Text>
                </View>

                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="book-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, metricTypography, { color: colors.text }]}>
                    {formatLocalizedNumber(stats.chaptersRead, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:chaptersRead')}
                  </Text>
                </View>
              </View>
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader
                title={t('profile:showcase.title')}
                actionLabel={t('profile:editLink')}
                actionIconName="create-outline"
                onAction={() => setShowcaseModalOpen(true)}
                testID="profile-edit-showcase"
              />
              {showcaseItems.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {t('profile:showcase.empty')}
                  </Text>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.showcaseShelf}
                >
                  {showcaseItems.map((item) => (
                    <MediaCard
                      key={item.mediaId}
                      id={item.mediaId}
                      title={item.title}
                      kind={item.kind}
                      posterUrl={item.posterUrl}
                      layout="vertical"
                      width={104}
                      showRatingBadge={false}
                      {...(onOpenMedia !== undefined
                        ? { onPress: () => onOpenMedia(item.mediaId) }
                        : {})}
                    />
                  ))}
                </ScrollView>
              )}
            </View>

            <View style={{ gap: 11 }} testID="profile-pinned-tier-lists-card">
              <SectionHeader
                title={t('profile:tierListsSection')}
                actionLabel={t('profile:editLink')}
                actionIconName="create-outline"
                onAction={handleOpenPinsSheet}
                testID="profile-edit-tier-pins"
              />

              {pinnedTierBoards.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {t('tierLists:integration.pinLimitNotice')}
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {pinnedTierBoards.map((board) => {
                    const doc = board.document ?? board.serverSnapshot?.document ?? null;
                    const kind = doc?.kind ?? 'list';
                    const title = doc?.title ?? board.boardId;
                    const tierCount = doc?.tiers.length ?? 0;
                    const itemCount = doc?.items.length ?? 0;
                    const shareId = board.publication?.shareId;
                    const isPrivateBoard = board.visibility === 'private';

                    return (
                      <Pressable
                        key={board.boardId}
                        disabled={shareId === undefined || onOpenPublicTierBoard === undefined}
                        onPress={() => {
                          if (shareId !== undefined && onOpenPublicTierBoard !== undefined) {
                            onOpenPublicTierBoard(kind, shareId);
                          }
                        }}
                        accessibilityRole="button"
                        testID={`profile-pinned-tier-${board.boardId}`}
                        style={(state) => {
                          const hovered = isPressableHovered(state);
                          return [
                            styles.boardCard,
                            {
                              backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
                              borderColor: hovered
                                ? colors.borderHover
                                : highContrast
                                  ? colors.border
                                  : colors.borderSubtle,
                              borderWidth: highContrast ? 2 : 1,
                              opacity: state.pressed ? 0.88 : 1,
                              transform: reduceMotion
                                ? undefined
                                : [{ scale: hovered ? 1.005 : 1 }],
                            },
                          ];
                        }}
                      >
                        <View style={styles.boardTitleRow}>
                          <Text
                            style={{
                              color: colors.text,
                              fontSize: typography.sectionTitle.fontSize,
                              lineHeight: typography.sectionTitle.lineHeight,
                              fontWeight: '700',
                              letterSpacing: -0.5,
                              flex: 1,
                            }}
                            numberOfLines={1}
                          >
                            {title}
                          </Text>
                          <Ionicons name="open-outline" size={18} color={colors.muted} />
                        </View>
                        <View style={styles.boardMetaRow}>
                          <Text
                            style={{
                              color: colors.muted,
                              fontSize: typography.micro.fontSize,
                              lineHeight: typography.micro.lineHeight,
                            }}
                          >
                            {doc !== null
                              ? t('tierLists:hub.tiersAndItems', {
                                  tiers: tierCount,
                                  items: itemCount,
                                })
                              : t('tierLists:hub.status.public')}
                          </Text>
                          <Badge
                            label={
                              isPrivateBoard
                                ? t('tierLists:hub.status.private')
                                : kind === 'template'
                                  ? t('tierLists:hub.status.template')
                                  : t('tierLists:hub.status.public')
                            }
                            iconName={isPrivateBoard ? 'lock-closed-outline' : 'globe-outline'}
                            tone="neutral"
                          />
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      <Sheet
        visible={editSheetOpen}
        title={t('profile:edit.title')}
        onClose={() => setEditSheetOpen(false)}
        testID="profile-edit-sheet"
        footer={
          <Button
            label={t('profile:editor.saveChanges')}
            onPress={() => {
              void handleSaveProfile();
            }}
            variant="primary"
            leftSlot={<Ionicons name="checkmark" size={19} color={colors.onAccent} />}
            loading={isSaving}
            fullWidth
            testID="profile-save-button"
          />
        }
      >
        {profile !== null ? (
          <View style={styles.editorPhotoRow}>
            {renderAvatar(profile.displayName, profile.publicAvatarUrl)}
            <View style={styles.editorPhotoMeta}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: '700',
                }}
              >
                {t('profile:editor.photoTitle')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
                numberOfLines={1}
              >
                {profile.displayName}
              </Text>
            </View>
          </View>
        ) : null}

        <TextInput
          label={t('profile:edit.displayNameLabel')}
          value={displayNameDraft}
          onChangeText={(text) => {
            setDisplayNameDraft(text);
            if (displayNameError !== null) {
              setDisplayNameError(null);
            }
          }}
          placeholder={t('profile:edit.displayNamePlaceholder')}
          error={displayNameError}
          testID="profile-display-name-input"
        />

        <TextInput
          label={t('profile:edit.handleLabel')}
          value={handleDraft}
          onChangeText={(text) => {
            setHandleDraft(text);
            if (handleError !== null) {
              setHandleError(null);
            }
          }}
          placeholder={t('profile:edit.handlePlaceholder')}
          hint={t('profile:edit.handleHint', { url: draftPreviewUrl })}
          error={handleError}
          rightSlot={<Ionicons name="at-outline" size={20} color={colors.muted} />}
          autoCapitalize="none"
          autoCorrect={false}
          testID="profile-handle-input"
        />

        <TextInput
          label={t('profile:edit.bioLabel')}
          value={bioDraft}
          onChangeText={setBioDraft}
          placeholder={t('profile:edit.bioPlaceholder')}
          multiline
          numberOfLines={3}
          testID="profile-bio-input"
        />

        <View style={{ gap: 6 }}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('profile:editor.visibilityLabel')}
          </Text>
          <SegmentedControl
            options={visibilityOptions}
            value={visibilityDraft}
            onChange={setVisibilityDraft}
            accessibilityLabel={t('profile:editor.visibilityLabel')}
            testID="profile-visibility-switch"
          />
        </View>

        {!isOnline && visibilityDraft !== profile?.visibility ? (
          <ErrorBanner message={t('profile:visibility.offlineNotice')} tone="warning" />
        ) : null}

        <Switch
          label={t('profile:visibility.showStatsLabel')}
          value={showStatsDraft}
          onValueChange={setShowStatsDraft}
        />

        <Switch
          label={t('profile:visibility.showShowcaseLabel')}
          value={showShowcaseDraft}
          onValueChange={setShowShowcaseDraft}
        />

        <View style={{ gap: 10 }}>
          <SectionHeader
            title={t('profile:editor.showcaseHeading')}
            actionLabel={t('profile:editLink')}
            actionIconName="create-outline"
            onAction={() => {
              setEditSheetOpen(false);
              setShowcaseModalOpen(true);
            }}
          />
          {showcaseItems.length === 0 ? (
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {t('profile:showcase.empty')}
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.showcaseShelf}
            >
              {showcaseItems.map((item) => (
                <MediaCard
                  key={item.mediaId}
                  id={item.mediaId}
                  title={item.title}
                  kind={item.kind}
                  posterUrl={item.posterUrl}
                  layout="vertical"
                  width={104}
                  showRatingBadge={false}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {profile !== null && profile.visibility === 'public' && canonicalUrl !== null ? (
          <View style={{ gap: 8 }}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
              numberOfLines={1}
            >
              {canonicalUrl}
            </Text>
            <View style={styles.splitRow}>
              <Button
                label={copiedFeedback ? t('common:actions.copied') : t('common:actions.copyLink')}
                onPress={() => {
                  void handleCopyUrl();
                }}
                variant="secondary"
                size="sm"
                style={styles.flexButton}
                testID="profile-copy-link"
              />
              <Button
                label={t('common:actions.share')}
                onPress={() => {
                  void handleShareUrl();
                }}
                variant="outline"
                size="sm"
                style={styles.flexButton}
                testID="profile-share-link"
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={previewSheetOpen}
        title={t('profile:visibility.previewPublic')}
        onClose={() => setPreviewSheetOpen(false)}
        testID="profile-public-preview-sheet"
      >
        {previewModel !== null ? (
          <PublicProfileView
            profile={previewModel}
            showPreviewNotice
            onOpenPublicTierBoard={onOpenPublicTierBoard}
            testID="profile-public-preview-view"
          />
        ) : null}
      </Sheet>

      <Sheet
        visible={pinsSheetOpen}
        title={t('tierLists:integration.profilePinsTitle')}
        onClose={() => setPinsSheetOpen(false)}
        testID="profile-tier-pins-sheet"
        footer={
          <View style={styles.splitRow}>
            <Button
              label={t('common:actions.cancel')}
              onPress={() => setPinsSheetOpen(false)}
              variant="secondary"
              style={styles.flexButton}
            />
            <Button
              label={t('common:actions.save')}
              onPress={() => {
                void handleSaveTierPins();
              }}
              loading={isSaving}
              style={styles.flexButton}
              testID="profile-tier-pins-save"
            />
          </View>
        }
      >
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {`${t('tierLists:integration.pinLimitNotice')} (${pinsDraft.length}/${MAX_PINNED_TIER_BOARDS})`}
        </Text>

        {publishedTierBoards.length === 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
            }}
          >
            {t('tierLists:hub.empty.listsDescription')}
          </Text>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {publishedTierBoards.map((board) => {
              const title =
                board.document?.title ?? board.serverSnapshot?.document.title ?? board.boardId;
              const kind =
                board.document?.kind ?? board.serverSnapshot?.document.kind ?? 'list';
              const isSelected = pinsDraft.includes(board.boardId);
              const limitDisabled = !isSelected && pinsDraft.length >= MAX_PINNED_TIER_BOARDS;
              return (
                <Switch
                  key={board.boardId}
                  label={title}
                  description={
                    kind === 'template'
                      ? t('tierLists:hub.status.template')
                      : t('tierLists:hub.status.public')
                  }
                  value={isSelected}
                  disabled={limitDisabled}
                  onValueChange={() => handleTogglePinDraft(board.boardId)}
                  testID={`profile-pin-toggle-${board.boardId}`}
                />
              );
            })}
          </View>
        )}
      </Sheet>

      <ShowcaseEditorModal
        visible={showcaseModalOpen}
        candidates={eligibleShowcaseCandidates}
        selectedMediaIds={synchronizedShowcaseMediaIds}
        onSave={(nextIds) => {
          void handleSaveShowcase(nextIds);
        }}
        onClose={() => setShowcaseModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  guestCard: {
    borderRadius: 15,
    padding: 17,
  },
  profileHero: {
    borderRadius: 17,
    padding: 13,
    overflow: 'hidden',
    position: 'relative',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 42,
  },
  heroIdentityMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  avatarBox: {
    width: 53,
    height: 53,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  splitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  stackedRow: {
    flexDirection: 'column',
  },
  flexButton: {
    flex: 1,
  },
  metricCard: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  metricValue: {
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  lockedShowcaseCard: {
    borderRadius: 15,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptyCard: {
    borderRadius: 15,
    padding: 13,
  },
  showcaseShelf: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 2,
  },
  boardCard: {
    borderRadius: 15,
    padding: 12,
    gap: 7,
  },
  boardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  boardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  editorPhotoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  editorPhotoMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
