import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import {
  TierBoardEditorScreen,
  type TierBoardKind,
  type TierBoardRecord,
} from '@/features/tier-lists';
import { getIsOnline, subscribeConnectivity } from '@/lib/network';
import { useTheme } from '@/theme';

import { parseTierBoardIdParam } from '../../route-params';

function useNetworkStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => getIsOnline());

  useEffect(() => {
    setIsOnline(getIsOnline());
    return subscribeConnectivity(setIsOnline);
  }, []);

  return isOnline;
}

export default function TierTemplateEditorRoute(): ReactElement {
  const router = useRouter();
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { colors, spacing } = useTheme();
  const rawParams = useLocalSearchParams();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const isAuthenticated = useAuthStore((state) => state.status === 'authenticated');
  const isOnline = useNetworkStatus();

  const boardId = parseTierBoardIdParam(rawParams.id);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/tier-lists');
    }
  }, [router]);

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenPublicBoard = useCallback(
    (kind: TierBoardKind, shareId: string) => {
      if (kind === 'template') {
        router.push({
          pathname: '/templates/[shareId]',
          params: { shareId },
        });
      } else {
        router.push({
          pathname: '/t/[shareId]',
          params: { shareId },
        });
      }
    },
    [router],
  );

  const handleRequireSignIn = useCallback(() => {
    if (boardId === null) {
      router.push('/auth/sign-in');
      return;
    }
    router.push({
      pathname: '/auth/sign-in',
      params: { returnTo: `/tier-templates/${boardId}/edit` },
    });
  }, [boardId, router]);

  const handleSavedAsNewCopy = useCallback(
    (board: TierBoardRecord) => {
      const kind = board.document?.kind ?? 'template';
      if (kind === 'template') {
        router.replace({
          pathname: '/tier-templates/[id]/edit',
          params: { id: board.boardId },
        });
      } else {
        router.replace({
          pathname: '/tier-lists/[id]/edit',
          params: { id: board.boardId },
        });
      }
    },
    [router],
  );

  if (boardId === null) {
    return (
      <View style={[styles.container, { backgroundColor: colors.surface }]}>
        <HeadBar title={t('tierLists:title')} showBack onBack={handleBack} />
        <View style={[styles.fallbackBody, { padding: spacing.md }]}>
          <EmptyState
            title={t('errors:notFound')}
            description={t('tierLists:errors.boardNotFound')}
            primaryAction={{
              label: t('common:actions.back'),
              onPress: handleBack,
            }}
            testID="tier-template-edit-invalid-param"
          />
        </View>
      </View>
    );
  }

  return (
    <TierBoardEditorScreen
      scopeId={activeScopeId}
      boardId={boardId}
      isAuthenticated={isAuthenticated}
      isOnline={isOnline}
      onBack={handleBack}
      onOpenMedia={handleOpenMedia}
      onOpenPublicBoard={handleOpenPublicBoard}
      onRequireSignIn={handleRequireSignIn}
      onDeleted={handleBack}
      onSavedAsNewCopy={handleSavedAsNewCopy}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  fallbackBody: {
    flex: 1,
    justifyContent: 'center',
  },
});
