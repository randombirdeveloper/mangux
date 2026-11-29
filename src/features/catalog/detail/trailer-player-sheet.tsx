import Ionicons from '@expo/vector-icons/Ionicons';
import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { WebView } from 'react-native-webview';

import { Badge, Button, Chip, ChipRow, Sheet } from '@/components/ui';
import { useTheme } from '@/theme';
import type { MediaVideo } from '@/types';

import { resolveActiveTrailer } from './detail-presentation';
import {
  buildTrailerEmbedUrl,
  buildTrailerExternalUrl,
  sortTrailers,
} from './trailer-utils';

export interface TrailerPlayerSheetProps {
  readonly visible: boolean;
  readonly trailers: readonly MediaVideo[];
  readonly mediaTitle: string;
  readonly preferredLanguage: string;
  readonly onClose: () => void;
}

export function TrailerPlayerSheet({
  visible,
  trailers,
  mediaTitle,
  preferredLanguage,
  onClose,
}: TrailerPlayerSheetProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const sortedTrailers = useMemo(
    () => sortTrailers(trailers, preferredLanguage),
    [preferredLanguage, trailers],
  );

  const [selectedTrailerId, setSelectedTrailerId] = useState<string | null>(null);
  const [embedLoading, setEmbedLoading] = useState(true);
  const [embedFailed, setEmbedFailed] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activeTrailer = useMemo(
    () => resolveActiveTrailer(sortedTrailers, selectedTrailerId),
    [selectedTrailerId, sortedTrailers],
  );

  useEffect(() => {
    if (!visible) {
      setSelectedTrailerId(null);
      setEmbedFailed(false);
      setEmbedLoading(true);
      return;
    }
    setEmbedFailed(false);
    setEmbedLoading(true);
  }, [visible, activeTrailer?.id]);

  const embedUrl = useMemo(
    () => (activeTrailer !== null ? buildTrailerEmbedUrl(activeTrailer) : null),
    [activeTrailer],
  );

  const externalUrl = useMemo(
    () => (activeTrailer !== null ? buildTrailerExternalUrl(activeTrailer) : null),
    [activeTrailer],
  );

  const handleOpenExternal = useCallback(async () => {
    if (externalUrl === null) {
      return;
    }
    try {
      await Linking.openURL(externalUrl);
    } catch {
      return;
    }
  }, [externalUrl]);

  const handleRetryEmbed = useCallback(() => {
    setEmbedFailed(false);
    setEmbedLoading(true);
    setReloadNonce((prev) => prev + 1);
  }, []);

  const handleSelectTrailer = useCallback((trailerId: string) => {
    setSelectedTrailerId(trailerId);
    setEmbedFailed(false);
    setEmbedLoading(true);
  }, []);

  const externalButtonLabel =
    activeTrailer?.site === 'vimeo'
      ? t('catalog:detail.openInVimeo')
      : t('catalog:detail.openInYoutube');

  const activeTrailerTypeLabel =
    activeTrailer !== null
      ? t(`catalog:detail.trailerTypes.${activeTrailer.videoType}`)
      : null;

  const accessibleExternalTitle =
    activeTrailer !== null && activeTrailer.title.trim().length > 0
      ? activeTrailer.title
      : mediaTitle;

  return (
    <Sheet
      visible={visible}
      title={t('catalog:detail.trailerSheetTitle')}
      onClose={onClose}
      testID="trailer-player-sheet"
    >
      {activeTrailer !== null ? (
        <View style={[styles.content, { gap: spacing.sm }]}>
          <View
            style={[
              styles.playerFrame,
              {
                borderRadius: radii.md,
                backgroundColor: colors.surface,
                borderColor: highContrast ? colors.border : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
              },
            ]}
          >
            {visible && embedUrl !== null && !embedFailed ? (
              Platform.OS === 'web' ? (
                createElement('iframe', {
                  key: `${activeTrailer.id}-${reloadNonce}`,
                  src: embedUrl,
                  title: activeTrailer.title,
                  allow:
                    'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
                  allowFullScreen: true,
                  onLoad: () => setEmbedLoading(false),
                  onError: () => {
                    setEmbedLoading(false);
                    setEmbedFailed(true);
                  },
                  style: { width: '100%', height: '100%', border: 0 },
                })
              ) : (
                <WebView
                  key={`${activeTrailer.id}-${reloadNonce}`}
                  source={{ uri: embedUrl }}
                  style={styles.webview}
                  allowsFullscreenVideo
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  javaScriptEnabled
                  domStorageEnabled
                  onLoadEnd={() => setEmbedLoading(false)}
                  onError={() => {
                    setEmbedLoading(false);
                    setEmbedFailed(true);
                  }}
                  onHttpError={() => {
                    setEmbedLoading(false);
                    setEmbedFailed(true);
                  }}
                />
              )
            ) : null}

            {visible && embedLoading && !embedFailed && embedUrl !== null ? (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  styles.overlayState,
                  { backgroundColor: colors.surface, gap: spacing.xs },
                ]}
              >
                <ActivityIndicator size="small" color={colors.accent} />
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('catalog:detail.trailerLoading')}
                </Text>
              </View>
            ) : null}

            {embedFailed || embedUrl === null ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  styles.overlayState,
                  {
                    backgroundColor: colors.surfaceRaised,
                    padding: spacing.md,
                    gap: spacing.sm,
                  },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={26} color={colors.warning} />
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                    textAlign: 'center',
                  }}
                >
                  {t('catalog:detail.trailerLoadError')}
                </Text>
                {embedUrl !== null ? (
                  <Button
                    label={t('common:actions.retry')}
                    variant="secondary"
                    size="md"
                    onPress={handleRetryEmbed}
                    testID="trailer-embed-retry"
                  />
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={[styles.metaBlock, { gap: spacing.xs }]}>
            <View style={styles.badgeRow}>
              {activeTrailerTypeLabel !== null ? (
                <Badge label={activeTrailerTypeLabel} tone="softAccent" />
              ) : null}
              {activeTrailer.isOfficial ? (
                <Badge
                  label={t('catalog:detail.trailerOfficial')}
                  tone="success"
                  iconName="checkmark-circle-outline"
                />
              ) : null}
            </View>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.bodyStrong.fontSize,
                lineHeight: typography.bodyStrong.lineHeight,
                fontWeight: typography.bodyStrong.fontWeight,
              }}
              numberOfLines={2}
            >
              {activeTrailer.title}
            </Text>
          </View>

          {externalUrl !== null ? (
            <Button
              label={externalButtonLabel}
              variant="outline"
              size="md"
              fullWidth
              onPress={() => void handleOpenExternal()}
              leftSlot={<Ionicons name="open-outline" size={18} color={colors.text} />}
              accessibilityLabel={t('catalog:detail.openExternalVideoA11y', {
                title: accessibleExternalTitle,
              })}
              testID="trailer-open-external"
            />
          ) : null}

          {sortedTrailers.length > 1 ? (
            <ChipRow
              accessibilityLabel={t('catalog:detail.trailerSheetTitle')}
              testID="trailer-selector-row"
            >
              {sortedTrailers.map((trailer) => {
                const typeLabel = t(`catalog:detail.trailerTypes.${trailer.videoType}`);
                const officialSuffix = trailer.isOfficial
                  ? ` · ${t('catalog:detail.trailerOfficial')}`
                  : '';
                const chipLabel = `${typeLabel}${officialSuffix} · ${trailer.title}`;
                return (
                  <Chip
                    key={trailer.id}
                    label={chipLabel}
                    selected={trailer.id === activeTrailer.id}
                    iconName={trailer.isOfficial ? 'checkmark-circle-outline' : 'play-outline'}
                    onPress={() => handleSelectTrailer(trailer.id)}
                    accessibilityLabel={chipLabel}
                    style={styles.selectorChip}
                    testID={`trailer-selector-${trailer.id}`}
                  />
                );
              })}
            </ChipRow>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
  },
  playerFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  overlayState: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBlock: {
    width: '100%',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  selectorChip: {
    minHeight: 44,
    maxWidth: 260,
  },
});
