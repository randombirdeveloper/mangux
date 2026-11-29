import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, SectionHeader, Sheet } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { isPressableHovered, useTheme } from '@/theme';
import type { MediaCastMember, MediaKind, UiLanguage } from '@/types';

import {
  extractPersonInitials,
  formatVoiceLanguageBadge,
} from './detail-presentation';

const CAST_CARD_WIDTH = 112;
const CAST_PORTRAIT_HEIGHT = 124;
const CAST_CARD_GAP = 10;
const CAST_CARD_STRIDE = CAST_CARD_WIDTH + CAST_CARD_GAP;
const FULL_CAST_THRESHOLD = 4;

export interface DetailCastSectionProps {
  readonly cast: readonly MediaCastMember[];
  readonly mediaKind: MediaKind | null;
  readonly noStore?: boolean;
  readonly uiLanguage: UiLanguage;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
}

interface CastItemRenderProps {
  readonly member: MediaCastMember;
  readonly noStore: boolean;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
}

const CastCard = memo(function CastCard({
  member,
  noStore,
  onOpenPerson,
}: CastItemRenderProps): ReactElement {
  const { t } = useTranslation(['catalog']);
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [member.profileUrl]);

  const showImage =
    member.profileUrl !== null && member.profileUrl.length > 0 && !imageFailed;
  const initials = extractPersonInitials(member.personName);
  const voiceCode =
    member.roleKind === 'voice'
      ? formatVoiceLanguageBadge(member.voiceLanguage)
      : null;
  const characterLabel =
    member.characterName !== null && member.characterName.trim().length > 0
      ? member.characterName
      : t('catalog:detail.unknownCharacter');

  return (
    <Pressable
      accessible
      disabled={member.personId === null || onOpenPerson === undefined}
      onPress={() => { if (member.personId !== null) onOpenPerson?.(member.personId); }}
      accessibilityRole={member.personId !== null && onOpenPerson !== undefined ? 'button' : 'text'}
      accessibilityHint={member.personId !== null && onOpenPerson !== undefined ? t('catalog:person.openHint') : undefined}
      accessibilityLabel={t('catalog:detail.characterRoleA11y', {
        actor: member.personName,
        character: characterLabel,
      })}
      testID={`cast-card-${member.id}`}
      style={(state) => [
        styles.card,
        {
          opacity: state.pressed ? 0.78 : 1,
          backgroundColor: colors.surfaceRaised,
          borderColor: highContrast ? colors.border : colors.borderSubtle,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.md,
        },
      ]}
    >
      <View
        style={[
          styles.portraitWrap,
          { backgroundColor: colors.surfaceOverlay },
        ]}
      >
        {showImage && member.profileUrl !== null ? (
          <Image
            source={resolveCatalogImageSource(member.profileUrl)}
            style={styles.portraitImage}
            contentFit="cover"
            cachePolicy={noStore ? 'none' : 'memory-disk'}
            transition={reduceMotion ? 0 : 180}
            onError={() => setImageFailed(true)}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={styles.avatarFallback}>
            <View
              style={[
                styles.avatarCircle,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 1.5 : 1,
                  borderRadius: radii.pill,
                },
              ]}
            >
              {initials.length > 0 ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.subtitle.fontSize,
                    lineHeight: typography.subtitle.lineHeight,
                    fontWeight: '700',
                  }}
                >
                  {initials}
                </Text>
              ) : (
                <Ionicons name="person-outline" size={24} color={colors.muted} />
              )}
            </View>
          </View>
        )}

        {voiceCode !== null ? (
          <View
            style={[
              styles.voicePill,
              {
                backgroundColor: colors.pillOverlayBg,
                borderRadius: radii.xs,
                borderColor: highContrast ? colors.onScrim : 'transparent',
                borderWidth: highContrast ? 1 : 0,
              },
            ]}
          >
            <Text
              style={{
                color: colors.onScrim,
                fontSize: typography.eyebrow.fontSize - 1,
                lineHeight: typography.eyebrow.lineHeight - 1,
                fontWeight: '700',
              }}
            >
              {voiceCode}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.cardBody, { padding: spacing.xs }]}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
            fontWeight: '700',
          }}
          numberOfLines={2}
        >
          {member.personName}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
          numberOfLines={2}
        >
          {characterLabel}
        </Text>
        {member.episodeCount !== null && member.episodeCount > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              fontWeight: '600',
            }}
            numberOfLines={1}
          >
            {t('catalog:detail.episodeAppearances', { count: member.episodeCount })}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

const FullCastRow = memo(function FullCastRow({
  member,
  noStore,
  onOpenPerson,
}: CastItemRenderProps): ReactElement {
  const { t } = useTranslation(['catalog']);
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [member.profileUrl]);

  const showImage =
    member.profileUrl !== null && member.profileUrl.length > 0 && !imageFailed;
  const initials = extractPersonInitials(member.personName);
  const voiceCode =
    member.roleKind === 'voice'
      ? formatVoiceLanguageBadge(member.voiceLanguage)
      : null;
  const characterLabel =
    member.characterName !== null && member.characterName.trim().length > 0
      ? member.characterName
      : t('catalog:detail.unknownCharacter');

  return (
    <Pressable
      accessible
      disabled={member.personId === null || onOpenPerson === undefined}
      onPress={() => { if (member.personId !== null) onOpenPerson?.(member.personId); }}
      accessibilityRole={member.personId !== null && onOpenPerson !== undefined ? 'button' : 'text'}
      accessibilityHint={member.personId !== null && onOpenPerson !== undefined ? t('catalog:person.openHint') : undefined}
      testID={`full-cast-row-${member.id}`}
      accessibilityLabel={t('catalog:detail.characterRoleA11y', {
        actor: member.personName,
        character: characterLabel,
      })}
      style={(state) => [
        styles.sheetRow,
        {
          opacity: state.pressed ? 0.78 : 1,
          borderBottomColor: colors.borderSubtle,
          borderBottomWidth: highContrast ? 1.5 : 1,
          paddingVertical: spacing.xs,
          gap: spacing.sm,
        },
      ]}
    >
      <View
        style={[
          styles.sheetAvatar,
          {
            backgroundColor: colors.surfaceOverlay,
            borderRadius: radii.sm,
            borderColor: highContrast ? colors.border : colors.borderSubtle,
            borderWidth: highContrast ? 1.5 : 1,
          },
        ]}
      >
        {showImage && member.profileUrl !== null ? (
          <Image
            source={resolveCatalogImageSource(member.profileUrl)}
            style={styles.portraitImage}
            contentFit="cover"
            cachePolicy={noStore ? 'none' : 'memory-disk'}
            transition={reduceMotion ? 0 : 180}
            onError={() => setImageFailed(true)}
            accessibilityIgnoresInvertColors
          />
        ) : initials.length > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
              fontWeight: '700',
            }}
          >
            {initials}
          </Text>
        ) : (
          <Ionicons name="person-outline" size={20} color={colors.muted} />
        )}
      </View>

      <View style={styles.sheetRowMiddle}>
        <View style={styles.sheetNameRow}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.bodyStrong.fontSize,
              lineHeight: typography.bodyStrong.lineHeight,
              fontWeight: typography.bodyStrong.fontWeight,
              flexShrink: 1,
            }}
            numberOfLines={1}
          >
            {member.personName}
          </Text>
          {voiceCode !== null ? <Badge label={voiceCode} tone="neutral" /> : null}
        </View>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
          numberOfLines={2}
        >
          {characterLabel}
        </Text>
      </View>

      {member.episodeCount !== null && member.episodeCount > 0 ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
            fontWeight: '600',
            flexShrink: 0,
          }}
        >
          {t('catalog:detail.episodeAppearances', { count: member.episodeCount })}
        </Text>
      ) : null}
    </Pressable>
  );
});

export function DetailCastSection({
  cast,
  mediaKind,
  noStore = false,
  uiLanguage,
  onOpenPerson,
}: DetailCastSectionProps): ReactElement | null {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, typography } = useTheme();
  const [fullCastVisible, setFullCastVisible] = useState(false);

  const handleOpenPerson = useCallback((personId: string) => {
    setFullCastVisible(false);
    onOpenPerson?.(personId);
  }, [onOpenPerson]);

  const keyExtractor = useCallback((member: MediaCastMember) => member.id, []);

  const getItemLayout = useCallback(
    (_data: ArrayLike<MediaCastMember> | null | undefined, index: number) => ({
      length: CAST_CARD_STRIDE,
      offset: CAST_CARD_STRIDE * index,
      index,
    }),
    [],
  );

  const renderCastCard = useCallback(
    ({ item }: ListRenderItemInfo<MediaCastMember>) => (
      <CastCard member={item} noStore={noStore} onOpenPerson={onOpenPerson !== undefined ? handleOpenPerson : undefined} />
    ),
    [noStore, onOpenPerson, handleOpenPerson],
  );

  const renderFullCastRow = useCallback(
    ({ item }: ListRenderItemInfo<MediaCastMember>) => (
      <FullCastRow member={item} noStore={noStore} onOpenPerson={onOpenPerson !== undefined ? handleOpenPerson : undefined} />
    ),
    [noStore, onOpenPerson, handleOpenPerson],
  );

  if (cast.length === 0) {
    return null;
  }

  const sectionTitle =
    mediaKind === 'anime'
      ? t('catalog:detail.voiceCastSection')
      : t('catalog:detail.castSection');
  const showSeeAll = cast.length > FULL_CAST_THRESHOLD;
  const formattedCount = formatLocalizedNumber(cast.length, uiLanguage);

  return (
    <View style={styles.section} testID="detail-cast-section">
      <SectionHeader
        title={sectionTitle}
        rightSlot={
          showSeeAll ? (
            <Pressable
              onPress={() => setFullCastVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={t('catalog:detail.seeAllCastA11y', {
                count: cast.length,
              })}
              testID="detail-cast-see-all"
              style={(state) => {
                const hovered = isPressableHovered(state);
                return [
                  styles.seeAllButton,
                  { opacity: state.pressed ? 0.72 : hovered ? 0.85 : 1 },
                ];
              }}
            >
              <Text
                style={{
                  color: colors.accentText,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                  fontWeight: '700',
                }}
              >
                {t('catalog:detail.seeAllCast')}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.accentText} />
            </Pressable>
          ) : undefined
        }
      />

      <FlatList
        horizontal
        data={cast}
        keyExtractor={keyExtractor}
        renderItem={renderCastCard}
        getItemLayout={getItemLayout}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.horizontalListContent}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
      />

      {showSeeAll ? (
        <Sheet
          visible={fullCastVisible}
          title={`${sectionTitle} (${formattedCount})`}
          onClose={() => setFullCastVisible(false)}
          testID="detail-full-cast-sheet"
        >
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('catalog:detail.castMemberCount', { count: cast.length })}
          </Text>
          <FlatList
            data={cast}
            keyExtractor={keyExtractor}
            renderItem={renderFullCastRow}
            scrollEnabled={false}
            initialNumToRender={12}
          />
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 11,
  },
  seeAllButton: {
    minHeight: 44,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  horizontalListContent: {
    gap: CAST_CARD_GAP,
  },
  card: {
    width: CAST_CARD_WIDTH,
    overflow: 'hidden',
  },
  portraitWrap: {
    width: CAST_CARD_WIDTH,
    height: CAST_PORTRAIT_HEIGHT,
    position: 'relative',
    overflow: 'hidden',
  },
  portraitImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePill: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  cardBody: {
    gap: 3,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
  },
  sheetAvatar: {
    width: 48,
    height: 48,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sheetRowMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
