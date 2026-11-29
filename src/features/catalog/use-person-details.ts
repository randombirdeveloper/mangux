import { useInfiniteQuery } from '@tanstack/react-query';
import type { CatalogPersonCredit } from '@/types';
import { extractAppError, type CatalogRepository, type PersonDetailsRequest } from './repository';
import { useEffectiveSafeModePreference } from './use-media-details';

export function mergePersonCredits(credits: readonly CatalogPersonCredit[]): CatalogPersonCredit[] {
  const byId = new Map<string, CatalogPersonCredit>();
  for (const credit of credits) {
    const previous = byId.get(credit.media.id);
    byId.set(credit.media.id, {
      ...credit,
      characters: [...new Set([...(previous?.characters ?? []), ...credit.characters])],
    });
  }
  return [...byId.values()];
}

export function usePersonDetails(
  repository: CatalogRepository,
  request: Omit<PersonDetailsRequest, 'page' | 'signal'>,
) {
  const safeMode = useEffectiveSafeModePreference(request.safeMode);
  const query = useInfiniteQuery({
    queryKey: [
      'catalog',
      'person',
      repository.mode,
      request.provider,
      request.personId,
      request.contentLanguage,
      request.region,
      safeMode,
    ],
    queryFn: ({ signal, pageParam }) =>
      repository.getPersonDetails({ ...request, safeMode, page: pageParam, signal }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.person.nextPage ?? undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  return {
    ...query,
    person: query.data?.pages[0]?.person ?? null,
    credits: mergePersonCredits(query.data?.pages.flatMap((page) => page.person.credits) ?? []),
    partial: query.data?.pages.some((page) => page.person.partial) ?? false,
    appError: query.error !== null ? extractAppError(query.error) : null,
  };
}
