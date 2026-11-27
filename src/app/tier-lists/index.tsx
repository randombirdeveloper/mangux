import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { TierListsHubScreen, type TierBoardKind } from '@/features/tier-lists';

export default function TierListsHubRoute(): ReactElement {
  const router = useRouter();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/library');
    }
  }, [router]);

  const handleCreateNew = useCallback(
    (kind: TierBoardKind) => {
      router.push({
        pathname: '/tier-lists/new',
        params: { kind },
      });
    },
    [router],
  );

  const handleOpenBoard = useCallback(
    (boardId: string) => {
      router.push({
        pathname: '/tier-lists/[id]',
        params: { id: boardId },
      });
    },
    [router],
  );

  const handleEditBoard = useCallback(
    (boardId: string, kind: TierBoardKind) => {
      if (kind === 'template') {
        router.push({
          pathname: '/tier-templates/[id]/edit',
          params: { id: boardId },
        });
      } else {
        router.push({
          pathname: '/tier-lists/[id]/edit',
          params: { id: boardId },
        });
      }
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

  return (
    <TierListsHubScreen
      scopeId={activeScopeId}
      onBack={handleBack}
      onCreateNew={handleCreateNew}
      onOpenBoard={handleOpenBoard}
      onEditBoard={handleEditBoard}
      onOpenPublicBoard={handleOpenPublicBoard}
    />
  );
}
