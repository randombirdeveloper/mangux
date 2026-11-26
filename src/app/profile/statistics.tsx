import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { StatisticsScreen } from '@/features/profile';

export default function StatisticsRoute(): ReactElement {
  const router = useRouter();

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile');
    }
  }, [router]);

  return <StatisticsScreen onBack={handleBack} />;
}
