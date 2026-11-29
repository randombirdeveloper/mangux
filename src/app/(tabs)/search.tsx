import { useRouter } from 'expo-router';
import { useCallback, useRef, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { SearchScreen } from '@/features/search';
import type { PrimaryMediaKind } from '@/types';

export default function SearchTabRoute(): ReactElement {
  const router = useRouter();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const manualNonceCounterRef = useRef(0);

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenManualAdd = useCallback(
    (prefillTitle?: string, prefillKind?: PrimaryMediaKind) => {
      manualNonceCounterRef.current += 1;
      const manualNonce = `${Date.now()}-${manualNonceCounterRef.current}`;
      const trimmedTitle = prefillTitle?.trim();
      router.push({
        pathname: '/library',
        params: {
          openManualAdd: '1',
          manualNonce,
          ...(trimmedTitle !== undefined && trimmedTitle.length > 0
            ? { manualTitle: trimmedTitle }
            : {}),
          ...(prefillKind !== undefined ? { manualKind: prefillKind } : {}),
        },
      });
    },
    [router],
  );

  return (
    <SearchScreen
      scopeId={activeScopeId}
      onOpenMedia={handleOpenMedia}
      onOpenManualAdd={handleOpenManualAdd}
    />
  );
}
