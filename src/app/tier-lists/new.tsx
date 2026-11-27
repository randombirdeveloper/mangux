import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { NewTierBoardScreen, type TierBoardRecord } from '@/features/tier-lists';

import { parseNewTierBoardRouteParams } from '../route-params';

export default function NewTierBoardRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const parsed = parseNewTierBoardRouteParams(rawParams);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/tier-lists');
    }
  }, [router]);

  const handleCreated = useCallback(
    (board: TierBoardRecord) => {
      const kind = board.document?.kind ?? 'list';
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

  return (
    <NewTierBoardScreen
      scopeId={activeScopeId}
      {...(parsed.kind !== undefined ? { initialKind: parsed.kind } : {})}
      {...(parsed.fromBoardId !== undefined ? { fromBoardId: parsed.fromBoardId } : {})}
      onBack={handleBack}
      onCreated={handleCreated}
    />
  );
}
