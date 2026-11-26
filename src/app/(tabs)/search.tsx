import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { SearchScreen } from '@/features/search';

export default function SearchTabRoute(): ReactElement {
  const router = useRouter();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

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
    (prefillTitle?: string) => {
      const trimmedTitle = prefillTitle?.trim();
      router.push({
        pathname: '/library',
        params: {
          openManualAdd: '1',
          ...(trimmedTitle !== undefined && trimmedTitle.length > 0
            ? { manualTitle: trimmedTitle }
            : {}),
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
