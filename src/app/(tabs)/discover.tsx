import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { DiscoverScreen } from '@/features/discover';

import { parseDiscoverRouteParams } from '../route-params';

export default function DiscoverTabRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const parsed = parseDiscoverRouteParams(rawParams);

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenSearch = useCallback(() => {
    router.push('/search');
  }, [router]);

  return (
    <DiscoverScreen
      {...(parsed.category !== undefined ? { initialCategory: parsed.category } : {})}
      {...(parsed.sort !== undefined ? { initialSort: parsed.sort } : {})}
      onOpenMedia={handleOpenMedia}
      onOpenSearch={handleOpenSearch}
    />
  );
}
