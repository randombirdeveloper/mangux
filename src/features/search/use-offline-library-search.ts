import { useEffect, useRef, useState } from 'react';
import { subscribeLibraryScope, useLibraryRepository } from '@/features/library';
import type { OfflineSearchCandidate } from '@/features/library/repository';
import type { PrimaryMediaKind, UserMediaEntry } from '@/types';
import { normalizeSearchQuery } from './normalize';

const PAGE_SIZE = 100;
const MAX_RESULTS = 50;

export function useOfflineLibrarySearch(
  scopeId: string,
  enabled: boolean,
  normalizedQuery: string,
  category: PrimaryMediaKind | 'all',
): readonly OfflineSearchCandidate[] {
  const repository = useLibraryRepository();
  const generation = useRef(0);
  const [changeRevision, setChangeRevision] = useState(0);
  const [resolved, setResolved] = useState<{
    readonly key: string;
    readonly matches: readonly OfflineSearchCandidate[];
  }>({ key: '', matches: [] });
  const key = JSON.stringify([scopeId, normalizedQuery, category]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    return subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        setChangeRevision((revision) => revision + 1);
      }
    });
  }, [enabled, scopeId]);

  useEffect(() => {
    const requestGeneration = generation.current + 1;
    generation.current = requestGeneration;
    if (!enabled || normalizedQuery.length === 0) {
      setResolved({ key, matches: [] });
      return;
    }

    let cancelled = false;
    const loadMatches = async (): Promise<void> => {
      const matches: OfflineSearchCandidate[] = [];
      const mediaKind = category === 'all' ? undefined : category;
      let offset = 0;
      await repository.initialize();
      while (!cancelled && generation.current === requestGeneration) {
        const page = repository.listOfflineSearchCandidates !== undefined
          ? await repository.listOfflineSearchCandidates(scopeId, mediaKind, PAGE_SIZE, offset)
          : (await repository.listEntries(scopeId, {
              ...(mediaKind !== undefined ? { mediaKind } : {}),
              limit: PAGE_SIZE,
              offset,
            })).map((entry: UserMediaEntry) => ({
              id: entry.id,
              mediaId: entry.mediaId,
              mediaKind: entry.mediaKind,
              snapshotTitle: entry.snapshotTitle,
              snapshotPosterUrl: entry.snapshotPosterUrl,
              isManual: entry.isManual,
              status: entry.status,
            }));
        for (const candidate of page) {
          if (normalizeSearchQuery(candidate.snapshotTitle).includes(normalizedQuery)) {
            matches.push(candidate);
            if (matches.length >= MAX_RESULTS) {
              break;
            }
          }
        }
        if (matches.length >= MAX_RESULTS || page.length < PAGE_SIZE) {
          break;
        }
        offset += page.length;
      }
      if (!cancelled && generation.current === requestGeneration) {
        setResolved({ key, matches });
      }
    };

    void loadMatches().catch(() => {
      if (!cancelled && generation.current === requestGeneration) {
        setResolved({ key, matches: [] });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [category, changeRevision, enabled, key, normalizedQuery, repository, scopeId]);

  return resolved.key === key ? resolved.matches : [];
}
