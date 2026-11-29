import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState, type ReactElement } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeadBar } from '@/components/head-bar';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  IconButton,
  SectionHeader,
  Skeleton,
} from '@/components/ui';
import { resolveAppErrorTranslation } from '@/features/catalog';
import { formatLocalizedDate } from '@/i18n';
import { buildPublicTierListUrl, buildPublicTierTemplateUrl } from '@/lib/config';
import { useTheme } from '@/theme';
import type { PrimaryMediaKind, UiLanguage } from '@/types';
import { ReportBlockSheet } from './components/report-block-sheet';
import type {
  PublicTierCardDto,
  TierBoardKind,
  TierBoardRecord,
} from './types';
import { usePublicTierBoard } from './use-public-tier-board';

export interface PublicTierBoardScreenProps {
  readonly kind: TierBoardKind;
  readonly shareId: string;
  readonly scopeId: string;
  readonly isAuthenticated: boolean;
  readonly onBack?: () => void;
  readonly onOpenInApp?: () => void;
  readonly onRequireSignIn?: (returnTo: string) => void;
  readonly onTemplateCloned?: (board: TierBoardRecord) => void;
  readonly testID?: string;
}

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function getKindIconName(
  kind: PrimaryMediaKind,
): 'film-outline' | 'tv-outline' | 'sparkles-outline' | 'book-outline' | 'layers-outline' {
  switch (kind) {
    case 'movie':
      return 'film-outline';
    case 'series':
      return 'tv-outline';
    case 'anime':
      return 'sparkles-outline';
    case 'manga':
      return 'book-outline';
    case 'manhwa':
      return 'layers-outline';
    case 'manhua':
      return 'book-outline';
  }
}

function PublicPosterTile({
  card,
  compact = false,
}: {
  readonly card: PublicTierCardDto;
  readonly compact?: boolean;
}): ReactElement {
  const { colors, highContrast } = useTheme();
  const [posterFailed, setPosterFailed] = useState(false);
  const hasPoster = card.posterUrl !== null && card.posterUrl.length > 0 && !posterFailed;

  const width = compact ? 32 : 40;
  const height = compact ? 48 : 60;

  return (
    <View
      accessible
      accessibilityLabel={card.title}
      testID={`public-tier-card-${card.mediaId}`}
      style={[
        styles.posterTile,
        {
          width,
          height,
          backgroundColor: colors.surfaceOverlay,
          borderColor: highContrast ? colors.border : colors.borderSubtle,
          borderWidth: highContrast ? 1.5 : 1,
        },
      ]}
    >
      {hasPoster && card.posterUrl !== null ? (
        <Image
          source={{ uri: card.posterUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="none"
          onError={() => setPosterFailed(true)}
          accessibilityLabel={card.title}
        />
      ) : (
        <View style={styles.fallbackTile}>
          <Ionicons
            name={getKindIconName(card.kind)}
            size={compact ? 14 : 16}
            color={colors.accentText}
          />
        </View>
      )}
    </View>
  );
}

export function PublicTierBoardScreen({
  kind,
  shareId,
  scopeId,
  isAuthenticated,
  onBack,
  onOpenInApp,
  onRequireSignIn,
  onTemplateCloned,
  testID,
}: PublicTierBoardScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['tierLists', 'common', 'errors']);
  const { theme, colors, radii, spacing, typography, highContrast, textScaleMultiplier } =
    useTheme();
  const insets = useSafeAreaInsets();
  const locale = resolveUiLocale(i18n.language);

  const publicState = usePublicTierBoard(kind, shareId);
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [cloneErrorText, setCloneErrorText] = useState<string | null>(null);

  const canonicalUrl =
    kind === 'template'
      ? buildPublicTierTemplateUrl(shareId)
      : buildPublicTierListUrl(shareId);

  const returnToPath =
    kind === 'template' ? `/templates/${shareId}` : `/t/${shareId}`;

  const handleUseTemplate = async (): Promise<void> => {
    setCloneErrorText(null);
    if (!isAuthenticated) {
      onRequireSignIn?.(returnToPath);
      return;
    }
    try {
      const cloned = await publicState.cloneTemplate({ scopeId });
      onTemplateCloned?.(cloned);
    } catch {
      setCloneErrorText(t('tierLists:errors.templateUnavailable'));
    }
  };

  const handleShare = async (): Promise<void> => {
    const title = publicState.board?.title ?? t('tierLists:title');
    await Share.share({
      title,
      message: t('tierLists:publish.shareMessage', {
        title,
        url: canonicalUrl,
      }),
      url: canonicalUrl,
    });
  };

  const resolvedNetworkError =
    publicState.error !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(publicState.error);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : t('errors:network');

  const board = publicState.board;
  const sortedTiers =
    board !== null
      ? [...board.tiers].sort((left, right) => left.position - right.position)
      : [];
  const sortedPool =
    board !== null
      ? [...board.poolItems].sort((left, right) => left.position - right.position)
      : [];
  const hasAnyRankedCards = sortedTiers.some((tier) => tier.items.length > 0);

  const headlineFontSize = Math.round(33 * Math.min(textScaleMultiplier, 1.2));
  const headlineLineHeight = Math.round(36 * Math.min(textScaleMultiplier, 1.2));
  const rankFontSize = Math.round(24 * Math.min(textScaleMultiplier, 1.15));

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface }]}
      testID={testID ?? 'public-tier-board-screen'}
    >
      <HeadBar
        title={
          kind === 'template'
            ? t('tierLists:publicView.headerTemplate')
            : t('tierLists:publicView.headerList')
        }
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
        {...(board !== null
          ? {
              rightSlot: (
                <IconButton
                  iconName="share-social-outline"
                  variant="default"
                  size="md"
                  accessibilityLabel={t('common:a11y.shareLink')}
                  onPress={() => {
                    void handleShare();
                  }}
                  testID="public-share-link-button"
                />
              ),
            }
          : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: 20, paddingTop: 8, paddingBottom: spacing.xxl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {publicState.status === 'loading' ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="100%" height={110} radius={radii.lg} />
            <Skeleton width="100%" height={160} radius={radii.lg} />
          </View>
        ) : publicState.isAuthorBlocked ? (
          <EmptyState
            title={
              kind === 'template'
                ? t('tierLists:publicView.templateUnavailableTitle')
                : t('tierLists:publicView.unavailableTitle')
            }
            description={t('tierLists:publicView.authorBlockedNotice')}
            {...(onOpenInApp !== undefined
              ? {
                  primaryAction: {
                    label: t('common:actions.back'),
                    onPress: onOpenInApp,
                  },
                }
              : {})}
            testID="public-tier-blocked-state"
          />
        ) : publicState.status === 'offline' ? (
          <EmptyState
            title={t('common:states.offline')}
            description={t('common:states.offlineNotice')}
            primaryAction={{
              label: t('common:actions.retry'),
              onPress: () => {
                void publicState.refresh();
              },
            }}
            testID="public-tier-offline-state"
          />
        ) : publicState.status === 'error' ? (
          <EmptyState
            title={
              kind === 'template'
                ? t('tierLists:publicView.templateUnavailableTitle')
                : t('tierLists:publicView.unavailableTitle')
            }
            description={resolvedNetworkError}
            primaryAction={{
              label: t('common:actions.retry'),
              onPress: () => {
                void publicState.refresh();
              },
            }}
            testID="public-tier-error-state"
          />
        ) : publicState.status === 'notFound' || board === null ? (
          <EmptyState
            title={
              kind === 'template'
                ? t('tierLists:publicView.templateUnavailableTitle')
                : t('tierLists:publicView.unavailableTitle')
            }
            description={
              kind === 'template'
                ? t('tierLists:publicView.templateUnavailableBody')
                : t('tierLists:publicView.unavailableBody')
            }
            {...(onOpenInApp !== undefined
              ? {
                  primaryAction: {
                    label: t('common:actions.back'),
                    onPress: onOpenInApp,
                  },
                }
              : {})}
            testID="public-tier-unavailable-state"
          />
        ) : (
          <View style={styles.contentWrap} testID="public-tier-board-content">
            <View style={styles.boardIntro}>
              <Badge
                label={
                  kind === 'template'
                    ? t('tierLists:publicView.publicTemplatePill')
                    : t('tierLists:publicView.publicListPill')
                }
                tone="softAccent"
                iconName={kind === 'template' ? 'grid-outline' : 'eye-outline'}
              />

              <Text
                accessibilityRole="header"
                style={{
                  color: colors.text,
                  fontSize: headlineFontSize,
                  lineHeight: headlineLineHeight,
                  fontWeight: '700',
                  letterSpacing: -1.1,
                }}
              >
                {board.title}
              </Text>

              {board.description.length > 0 ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.body.fontSize - 1,
                    lineHeight: typography.body.lineHeight - 1,
                  }}
                >
                  {board.description}
                </Text>
              ) : null}

              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {formatLocalizedDate(board.publishedAt, locale)}
              </Text>

              {cloneErrorText !== null ? (
                <ErrorBanner
                  message={cloneErrorText}
                  tone="danger"
                  onDismiss={() => setCloneErrorText(null)}
                />
              ) : null}
            </View>

            {!hasAnyRankedCards && sortedPool.length === 0 ? (
              <ErrorBanner
                message={t('tierLists:publicView.emptyCardsNotice')}
                tone="info"
                testID="public-empty-cards-notice"
              />
            ) : null}

            <View style={styles.sectionBlock}>
              <SectionHeader
                title={
                  kind === 'template'
                    ? t('tierLists:publicView.layoutHeading')
                    : t('tierLists:publicView.rankingHeading')
                }
                meta={t('tierLists:publicView.tierCountMeta', {
                  count: sortedTiers.length,
                })}
              />

              <View style={styles.tierStack}>
                {sortedTiers.map((tier) => {
                  const swatch = theme.tierColors[tier.colorKey];
                  const rowCards = [...tier.items].sort(
                    (left, right) => left.position - right.position,
                  );
                  return (
                    <View
                      key={`${tier.position}-${tier.label}`}
                      style={[
                        styles.tierRow,
                        {
                          backgroundColor: colors.surfaceRaised,
                          borderColor: highContrast ? colors.border : colors.borderSubtle,
                          borderWidth: highContrast ? 2 : 1,
                          minHeight: kind === 'template' ? 51 : 67,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.tierRankBlock,
                          { backgroundColor: swatch.background },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          style={{
                            color: swatch.text,
                            fontSize: rankFontSize,
                            lineHeight: Math.round(rankFontSize * 1.1),
                            fontWeight: '700',
                          }}
                        >
                          {tier.label}
                        </Text>
                        <Text
                          style={{
                            color: swatch.text,
                            fontSize: 9,
                            lineHeight: 11,
                            fontWeight: '600',
                            opacity: 0.9,
                          }}
                        >
                          {rowCards.length}
                        </Text>
                      </View>

                      <View style={styles.tierInner}>
                        {rowCards.length > 0 ? (
                          rowCards.map((card) => (
                            <PublicPosterTile key={card.mediaId} card={card} />
                          ))
                        ) : (
                          <Text
                            style={{
                              color: colors.muted,
                              fontSize: typography.micro.fontSize,
                              lineHeight: typography.micro.lineHeight,
                              marginLeft: 4,
                            }}
                          >
                            {t('tierLists:editor.noItemsYet')}
                          </Text>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            {sortedPool.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader
                  title={
                    kind === 'template'
                      ? t('tierLists:editor.starterPool')
                      : t('tierLists:editor.unrankedPool')
                  }
                />
                <View
                  style={[
                    styles.poolBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                    },
                  ]}
                >
                  {sortedPool.map((card) => (
                    <PublicPosterTile key={card.mediaId} card={card} compact />
                  ))}
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('tierLists:hub.counts.items', { count: sortedPool.length })}
                  </Text>
                </View>
              </View>
            ) : null}

            <Pressable
              onPress={() => setReportSheetOpen(true)}
              accessibilityRole="button"
              testID="public-report-button"
              style={styles.reportLink}
            >
              <Text
                style={{
                  color: colors.accentText,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {t('tierLists:publicView.reportContent')}
              </Text>
            </Pressable>

            {board.attributions.length > 0 ? (
              <View style={{ gap: spacing.xxs }}>
                {board.attributions.map((attribution) => (
                  <Text
                    key={attribution}
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {attribution}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {kind === 'template' && board !== null && !publicState.isAuthorBlocked ? (
        <View
          style={[
            styles.dock,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.borderSubtle,
              borderTopWidth: highContrast ? 2 : 1,
              paddingBottom: Math.max(insets.bottom, 10),
            },
          ]}
        >
          <Button
            label={
              isAuthenticated
                ? t('tierLists:publicView.useTemplate')
                : t('tierLists:publicView.signInToUseTemplate')
            }
            variant="primary"
            fullWidth
            leftSlot={<Ionicons name="copy-outline" size={18} color={colors.onAccent} />}
            loading={publicState.isCloning}
            onPress={() => {
              void handleUseTemplate();
            }}
            testID="public-use-template-button"
          />
        </View>
      ) : null}

      <ReportBlockSheet
        visible={reportSheetOpen}
        isAuthenticated={isAuthenticated}
        isSubmitting={publicState.isSubmittingModeration}
        onClose={() => setReportSheetOpen(false)}
        onReport={publicState.reportBoard}
        onBlockAuthor={publicState.blockAuthor}
        {...(onRequireSignIn !== undefined
          ? { onRequireSignIn: () => onRequireSignIn(returnToPath) }
          : {})}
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
  contentWrap: {
    gap: 18,
  },
  boardIntro: {
    gap: 7,
  },
  sectionBlock: {
    gap: 11,
  },
  tierStack: {
    gap: 5,
  },
  tierRow: {
    width: '100%',
    borderRadius: 11,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  tierRankBlock: {
    width: 43,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  tierInner: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
    padding: 5,
  },
  posterTile: {
    borderRadius: 5,
    overflow: 'hidden',
  },
  fallbackTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  poolBox: {
    width: '100%',
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  reportLink: {
    alignSelf: 'flex-start',
    minHeight: 28,
    justifyContent: 'center',
  },
  dock: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
