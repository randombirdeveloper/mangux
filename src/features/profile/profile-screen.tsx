import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  Sheet,
  Skeleton,
  Switch,
  TextInput,
} from '@/components/ui';
import { formatDurationMinutes, formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { PublicProfileSummary, UiLanguage } from '@/types';

import { normalizeHandle, validateHandle } from './handle-validation';
import { ShowcaseEditorModal } from './showcase-editor-modal';
import type { ProfileUpdateInput, ProfileVisibility } from './types';
import { buildCanonicalProfileUrl, useProfile } from './use-profile';

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter((part) => part.length > 0);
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
}

export function ProfileScreen({
  isOnline = true,
  onNavigateSignIn,
  onNavigateStatistics,
  onNavigateSettings,
  onOpenMedia,
}: ProfileScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['profile', 'stats', 'common', 'errors', 'legal']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);

  const {
    isAuthenticated,
    profile,
    stats,
    eligibleShowcaseCandidates,
    canonicalUrl,
    isLoading,
    isSaving,
    error,
    saveProfile,
    buildPreview,
    copyUrl,
    shareUrl,
    clearError,
  } = useProfile({ isOnline });

  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [handleDraft, setHandleDraft] = useState('');
  const [bioDraft, setBioDraft] = useState('');
  const [visibilityDraft, setVisibilityDraft] = useState<ProfileVisibility>('private');
  const [showStatsDraft, setShowStatsDraft] = useState(true);
  const [showShowcaseDraft, setShowShowcaseDraft] = useState(true);
  const [showcaseIdsDraft, setShowcaseIdsDraft] = useState<readonly string[]>([]);

  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [showcaseModalOpen, setShowcaseModalOpen] = useState(false);
  const [previewSheetOpen, setPreviewSheetOpen] = useState(false);
  const [previewModel, setPreviewModel] = useState<PublicProfileSummary | null>(null);

  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  useEffect(() => {
    if (profile !== null) {
      setDisplayNameDraft(profile.displayName);
      setHandleDraft(profile.handle);
      setBioDraft(profile.bio ?? '');
      setVisibilityDraft(profile.visibility);
      setShowStatsDraft(profile.showStats);
      setShowShowcaseDraft(profile.showShowcase);
      setShowcaseIdsDraft(profile.showcaseMediaIds);
    }
  }, [profile]);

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
    const activeIds = profile?.showcaseMediaIds ?? [];
    return activeIds
      .map((id) => candidateMap.get(id))
      .filter((item): item is (typeof eligibleShowcaseCandidates)[number] => item !== undefined);
  }, [eligibleShowcaseCandidates, profile?.showcaseMediaIds]);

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
      setTimeout(() => {
        setCopiedFeedback(false);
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
      <Pressable
        onPress={onNavigateSettings}
        accessibilityRole="button"
        accessibilityLabel={t('common:a11y.openSettings')}
        testID="profile-open-settings"
        style={[
          styles.iconButton,
          {
            borderRadius: radii.pill,
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            borderWidth: highContrast ? 1.5 : 1,
          },
        ]}
      >
        <Ionicons name="settings-outline" size={20} color={colors.text} />
      </Pressable>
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

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('profile:title')}
        {...(settingsButton !== undefined ? { rightSlot: settingsButton } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { padding: spacing.md, gap: spacing.md },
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
            <Skeleton width="100%" height={112} radius={radii.lg} />
            <Skeleton width="100%" height={88} radius={radii.lg} />
          </View>
        ) : !isAuthenticated || profile === null ? (
          <View style={{ gap: spacing.md }} testID="profile-guest-view">
            <EmptyState
              title={t('profile:guest.heading')}
              description={t('profile:guest.description')}
              {...(onNavigateSignIn !== undefined
                ? {
                    primaryAction: {
                      label: t('profile:guest.signInCta'),
                      onPress: onNavigateSignIn,
                    },
                  }
                : {})}
            />

            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    lineHeight: typography.subtitle.lineHeight,
                    fontWeight: typography.subtitle.fontWeight,
                  }}
                >
                  {t('stats:overviewHeading')}
                </Text>
                <Badge label={t('common:badges.guest')} tone="neutral" />
              </View>

              <View style={[styles.statGrid, { gap: spacing.sm }]}>
                <View style={styles.statCell}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {formatDurationMinutes(stats.totalWatchMinutes, locale)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('stats:watchTime')}
                  </Text>
                </View>

                <View style={styles.statCell}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {formatLocalizedNumber(stats.chaptersRead, locale)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('stats:chaptersRead')}
                  </Text>
                </View>
              </View>

              {onNavigateStatistics !== undefined ? (
                <Button
                  label={t('stats:viewFullStats')}
                  onPress={onNavigateStatistics}
                  variant="outline"
                  fullWidth
                  testID="profile-open-stats"
                />
              ) : null}
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.md }} testID="profile-authenticated-view">
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={[styles.identityRow, { gap: spacing.md }]}>
                <View
                  style={[
                    styles.avatarFallback,
                    {
                      backgroundColor: colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.onAccent,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {getInitials(profile.displayName)}
                  </Text>
                </View>

                <View style={styles.identityMeta}>
                  <View style={[styles.identityHeader, { gap: spacing.xs }]}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.subtitle.fontSize,
                        lineHeight: typography.subtitle.lineHeight,
                        fontWeight: typography.subtitle.fontWeight,
                        flex: 1,
                      }}
                      numberOfLines={1}
                    >
                      {profile.displayName}
                    </Text>
                    <Badge
                      label={
                        profile.visibility === 'public'
                          ? t('common:badges.public')
                          : t('common:badges.private')
                      }
                      tone={profile.visibility === 'public' ? 'success' : 'neutral'}
                    />
                  </View>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.body.fontSize,
                    }}
                  >
                    {`@${profile.handle}`}
                  </Text>
                </View>
              </View>

              {profile.bio !== null ? (
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.body.fontSize,
                    lineHeight: typography.body.lineHeight,
                  }}
                >
                  {profile.bio}
                </Text>
              ) : null}

              <View style={[styles.actionRow, { gap: spacing.xs }]}>
                <Button
                  label={t('profile:edit.title')}
                  onPress={() => setEditSheetOpen(true)}
                  variant="secondary"
                  size="sm"
                  style={styles.flexButton}
                  testID="profile-edit-button"
                />
                <Button
                  label={t('profile:visibility.previewPublic')}
                  onPress={handleOpenPreview}
                  variant="outline"
                  size="sm"
                  style={styles.flexButton}
                  testID="profile-preview-button"
                />
              </View>

              {profile.visibility === 'public' && canonicalUrl !== null ? (
                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                    }}
                    numberOfLines={1}
                  >
                    {canonicalUrl}
                  </Text>
                  <View style={[styles.actionRow, { gap: spacing.xs }]}>
                    <Button
                      label={
                        copiedFeedback
                          ? t('common:actions.copied')
                          : t('common:actions.copyLink')
                      }
                      onPress={() => {
                        void handleCopyUrl();
                      }}
                      variant="outline"
                      size="sm"
                      style={styles.flexButton}
                      testID="profile-copy-link"
                    />
                    <Button
                      label={t('common:actions.share')}
                      onPress={() => {
                        void handleShareUrl();
                      }}
                      size="sm"
                      style={styles.flexButton}
                      testID="profile-share-link"
                    />
                  </View>
                </View>
              ) : (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                  }}
                >
                  {t('profile:share.notPublicHint')}
                </Text>
              )}
            </View>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    fontWeight: typography.subtitle.fontWeight,
                  }}
                >
                  {t('stats:overviewHeading')}
                </Text>
                {stats.pendingSyncCount > 0 ? (
                  <Badge label={t('common:states.pendingSync')} tone="warning" />
                ) : null}
              </View>

              <View style={[styles.statGrid, { gap: spacing.sm }]}>
                <View style={styles.statCell}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {formatDurationMinutes(stats.totalWatchMinutes, locale)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('stats:watchTime')}
                  </Text>
                </View>
                <View style={styles.statCell}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {formatLocalizedNumber(stats.completedMovies + stats.completedEpisodes, locale)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('stats:completedEpisodes')}
                  </Text>
                </View>
                <View style={styles.statCell}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {formatLocalizedNumber(stats.chaptersRead, locale)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('stats:chaptersRead')}
                  </Text>
                </View>
              </View>

              {onNavigateStatistics !== undefined ? (
                <Button
                  label={t('stats:viewFullStats')}
                  onPress={onNavigateStatistics}
                  variant="outline"
                  fullWidth
                  testID="profile-open-stats"
                />
              ) : null}
            </View>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    fontWeight: typography.subtitle.fontWeight,
                  }}
                >
                  {t('profile:showcase.title')}
                </Text>
                <Button
                  label={t('common:actions.edit')}
                  onPress={() => setShowcaseModalOpen(true)}
                  variant="ghost"
                  size="sm"
                  testID="profile-edit-showcase"
                />
              </View>

              {showcaseItems.length === 0 ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.body.fontSize,
                    lineHeight: typography.body.lineHeight,
                  }}
                >
                  {t('profile:showcase.empty')}
                </Text>
              ) : (
                <View style={{ gap: spacing.xs }}>
                  {showcaseItems.map((item) => (
                    <MediaCard
                      key={item.mediaId}
                      id={item.mediaId}
                      title={item.title}
                      kind={item.kind}
                      posterUrl={item.posterUrl}
                      layout="horizontal"
                      {...(onOpenMedia !== undefined
                        ? { onPress: () => onOpenMedia(item.mediaId) }
                        : {})}
                    />
                  ))}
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
          <View style={[styles.actionRow, { gap: spacing.sm }]}>
            <Button
              label={t('profile:visibility.previewPublic')}
              onPress={handleOpenPreview}
              variant="outline"
              style={styles.flexButton}
            />
            <Button
              label={t('common:actions.save')}
              onPress={() => {
                void handleSaveProfile();
              }}
              loading={isSaving}
              style={styles.flexButton}
              testID="profile-edit-save"
            />
          </View>
        }
      >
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

        <Switch
          label={
            visibilityDraft === 'public'
              ? t('profile:visibility.publicLabel')
              : t('profile:visibility.privateLabel')
          }
          description={
            visibilityDraft === 'public'
              ? t('profile:visibility.publicDescription')
              : t('profile:visibility.privateDescription')
          }
          value={visibilityDraft === 'public'}
          onValueChange={(nextPublic) => setVisibilityDraft(nextPublic ? 'public' : 'private')}
          testID="profile-visibility-switch"
        />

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
      </Sheet>

      <Sheet
        visible={previewSheetOpen}
        title={t('profile:visibility.previewPublic')}
        onClose={() => setPreviewSheetOpen(false)}
        testID="profile-public-preview-sheet"
      >
        {previewModel !== null ? (
          <View style={{ gap: spacing.md }}>
            <View style={{ gap: spacing.xxs }}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.title.fontSize,
                  fontWeight: typography.title.fontWeight,
                }}
              >
                {previewModel.displayName}
              </Text>
              <Text style={{ color: colors.muted, fontSize: typography.body.fontSize }}>
                {`@${previewModel.handle}`}
              </Text>
              {previewModel.bio !== null ? (
                <Text style={{ color: colors.text, fontSize: typography.body.fontSize }}>
                  {previewModel.bio}
                </Text>
              ) : null}
            </View>

            {previewModel.showStats && previewModel.stats !== null ? (
              <View style={{ gap: spacing.xs }}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    fontWeight: typography.bodyStrong.fontWeight,
                  }}
                >
                  {`${t('stats:watchTime')}: ${formatDurationMinutes(previewModel.stats.totalWatchMinutes, locale)}`}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                  {`${t('stats:chaptersRead')}: ${formatLocalizedNumber(previewModel.stats.chaptersRead, locale)}`}
                </Text>
              </View>
            ) : null}

            {previewModel.showShowcase ? (
              <View style={{ gap: spacing.xs }}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    fontWeight: typography.bodyStrong.fontWeight,
                  }}
                >
                  {t('profile:showcase.title')}
                </Text>
                {previewModel.showcaseItems.length === 0 ? (
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('profile:showcase.empty')}
                  </Text>
                ) : (
                  previewModel.showcaseItems.map((item) => (
                    <MediaCard
                      key={item.mediaId}
                      id={item.mediaId}
                      title={item.title}
                      kind={item.kind}
                      posterUrl={item.posterUrl}
                      layout="horizontal"
                    />
                  ))
                )}
              </View>
            ) : null}

            <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
              {t('legal:privacyBody')}
            </Text>
          </View>
        ) : null}
      </Sheet>

      <ShowcaseEditorModal
        visible={showcaseModalOpen}
        candidates={eligibleShowcaseCandidates}
        selectedMediaIds={profile?.showcaseMediaIds ?? []}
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
  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarFallback: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityMeta: {
    flex: 1,
    gap: 2,
  },
  identityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flexButton: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  statCell: {
    minWidth: 100,
    flex: 1,
    gap: 2,
  },
});
