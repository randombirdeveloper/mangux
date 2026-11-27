import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState, IconButton, Skeleton } from '@/components/ui';
import { useTheme } from '@/theme';

import { PublicProfileView } from './public-profile-view';
import { buildCanonicalProfileUrl, shareProfileUrl, usePublicProfile } from './use-profile';

export interface PublicProfileScreenProps {
  readonly handle: string;
  readonly onOpenInApp?: () => void;
  readonly onOpenPublicTierBoard?: (kind: 'list' | 'template', shareId: string) => void;
  readonly onBack?: () => void;
}

export function PublicProfileScreen({
  handle,
  onOpenInApp,
  onOpenPublicTierBoard,
  onBack,
}: PublicProfileScreenProps): ReactElement {
  const { t } = useTranslation(['profile', 'navigation', 'errors', 'common']);
  const { colors, radii, spacing } = useTheme();

  const { result, isLoading, error, refresh } = usePublicProfile(handle);
  const availableProfile = result !== null && result.status === 'available' ? result.profile : null;

  const handleShare = (): void => {
    if (availableProfile === null) {
      return;
    }
    const url = buildCanonicalProfileUrl(availableProfile.handle);
    void shareProfileUrl({
      handle: availableProfile.handle,
      title: t('profile:share.title'),
      message: t('profile:share.message', {
        displayName: availableProfile.displayName,
        handle: availableProfile.handle,
        url,
      }),
    });
  };

  const shareButton =
    availableProfile !== null ? (
      <IconButton
        iconName="share-outline"
        onPress={handleShare}
        accessibilityLabel={t('common:a11y.shareProfile')}
        testID="public-profile-share-button"
      />
    ) : undefined;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('navigation:screens.publicProfile')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
        {...(shareButton !== undefined ? { rightSlot: shareButton } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24, gap: 20 },
        ]}
      >
        {isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="100%" height={140} radius={radii.lg} />
            <Skeleton width="100%" height={140} radius={radii.lg} />
          </View>
        ) : error !== null && error.retryable ? (
          <EmptyState
            title={t('profile:publicView.unavailableTitle')}
            description={t('errors:network')}
            primaryAction={{
              label: t('profile:retryLoad'),
              onPress: () => {
                void refresh();
              },
            }}
            {...(onOpenInApp !== undefined
              ? {
                  secondaryAction: {
                    label: t('profile:publicView.openInApp'),
                    onPress: onOpenInApp,
                  },
                }
              : {})}
            testID="public-profile-retry"
          />
        ) : availableProfile === null ? (
          <EmptyState
            title={t('profile:publicView.unavailableTitle')}
            description={t('profile:publicView.unavailableBody')}
            {...(onOpenInApp !== undefined
              ? {
                  primaryAction: {
                    label: t('profile:publicView.openInApp'),
                    onPress: onOpenInApp,
                  },
                }
              : {})}
            testID="public-profile-unavailable"
          />
        ) : (
          <PublicProfileView
            profile={availableProfile}
            onOpenPublicTierBoard={onOpenPublicTierBoard}
            testID="public-profile-available"
          />
        )}
      </ScrollView>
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
});
