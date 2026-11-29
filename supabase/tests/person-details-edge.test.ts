import { personDetailResponseSchema } from '@/features/catalog/repository';
import {
  DEFAULT_PROVIDER_POLICIES,
  KitsuProvider,
  TmdbProvider,
  type FetchLike,
  type ProviderPolicy,
} from '../functions/_shared/catalog/index';
import {
  handleCatalogRequest,
  type CatalogIndexRepository,
} from '../functions/catalog-api/handler';

const indexRepository: CatalogIndexRepository = {
  getHomeShelves: async () => ({
    featured: [],
    shelves: [],
    snapshotVersion: '1',
    partial: false,
  }),
  discover: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
  search: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
  getMediaById: async () => null,
};

function policy(
  provider: 'tmdb' | 'kitsu',
  fields: Partial<ProviderPolicy['fieldCapabilities']> = {},
): ProviderPolicy {
  return {
    ...DEFAULT_PROVIDER_POLICIES.prototype,
    provider,
    allowedKinds: provider === 'tmdb' ? ['movie', 'series'] : ['anime'],
    fieldCapabilities: {
      ...DEFAULT_PROVIDER_POLICIES.prototype.fieldCapabilities,
      ...fields,
    },
  };
}

const personDto = {
  id: 17419,
  name: 'Bryan Cranston',
  biography: 'Actor biography',
  birthday: '1956-03-07',
  deathday: null,
  place_of_birth: 'Los Angeles, California, USA',
  known_for_department: 'Acting',
  profile_path: '/bryan.jpg',
  also_known_as: ['Bryan Lee Cranston'],
  combined_credits: {
    cast: [
      {
        id: 1396,
        media_type: 'tv',
        name: 'Breaking Bad',
        character: 'Walter White',
        episode_count: 62,
        popularity: 100,
      },
      {
        id: 1396,
        media_type: 'tv',
        name: 'Breaking Bad',
        character: 'Heisenberg',
        episode_count: 62,
        popularity: 100,
      },
      {
        id: 49026,
        media_type: 'movie',
        title: 'The Dark Knight Rises',
        character: 'Role',
        vote_average: 7.8,
        vote_count: 200,
      },
      { id: 100, media_type: 'movie', title: 'Adult title', adult: true },
    ],
  },
};

function tmdbHandler(fetchFn: FetchLike, activePolicy = policy('tmdb')) {
  const adapter = new TmdbProvider({
    bearerToken: 'test-token',
    policy: activePolicy,
    fetchFn,
  });
  return (path = '/v1/people/tmdb/17419?locale=en&region=US&safeMode=true', signal?: AbortSignal) =>
    handleCatalogRequest(new Request(`https://catalog.invalid${path}`, { signal }), {
      indexRepository,
      liveProviders: [adapter],
      policies: { tmdb: activePolicy },
      liveFallbackTimeoutMs: 50,
    });
}

describe('actor details through the catalog API', () => {
  test('normalizes actor facts, combines roles, filters adult credits, and returns the client contract without storage', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(
      async () => new Response(JSON.stringify(personDto)),
    );
    const response = await tmdbHandler(fetchFn)();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const { person } = personDetailResponseSchema.parse(await response.json());
    expect(person).toMatchObject({
      id: '17419',
      name: 'Bryan Cranston',
      birthday: '1956-03-07',
      department: 'Acting',
      partial: false,
      nextPage: null,
    });
    expect(person.credits).toHaveLength(2);
    expect(person.credits[0]).toMatchObject({
      media: { id: 'tmdb:tv:1396' },
      characters: ['Walter White', 'Heisenberg'],
      episodeCount: 62,
    });
    expect(fetchFn.mock.calls[0]?.[0]).toContain('/person/17419?');
    expect(fetchFn.mock.calls[0]?.[0]).toContain('append_to_response=combined_credits');
  });

  test('falls back to English biography when Turkish is missing', async () => {
    const fetchFn: FetchLike = async (url) =>
      new Response(
        JSON.stringify(
          url.includes('language=en-US')
            ? { ...personDto, biography: 'English biography' }
            : { ...personDto, biography: '' },
        ),
      );
    const response = await tmdbHandler(fetchFn)('/v1/people/tmdb/17419?locale=tr&region=TR');
    const { person } = personDetailResponseSchema.parse(await response.json());
    expect(person.biography).toBe('English biography');
  });

  test('blocks disabled credits before any provider call and strips denied artwork, overview, and ratings', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(
      async () => new Response(JSON.stringify(personDto)),
    );
    const disabled = await tmdbHandler(fetchFn, policy('tmdb', { credits: 'disabled' }))();
    expect(disabled.status).toBe(503);
    expect(fetchFn).not.toHaveBeenCalled();
    const response = await tmdbHandler(
      fetchFn,
      policy('tmdb', {
        artwork: 'disabled',
        overview: 'disabled',
        ratings: 'disabled',
      }),
    )();
    const { person } = personDetailResponseSchema.parse(await response.json());
    expect(person.profileUrl).toBeNull();
    expect(person.biography).toBeNull();
    expect(
      person.credits.every(
        (credit) => credit.media.posterUrl === null && credit.media.sourceRating === null,
      ),
    ).toBe(true);
  });

  test('rejects malformed IDs, unsupported providers, invalid pages, and invalid upstream data', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(
      async () => new Response('{}'),
    );
    const handler = tmdbHandler(fetchFn);
    for (const path of [
      '/v1/people/tmdb/0',
      '/v1/people/tmdb/%2Fsecret',
      '/v1/people/imdb/17419',
      '/v1/people/tmdb/17419?page=-1',
    ]) {
      const response = await handler(path);
      expect(response.status).toBe(400);
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect((await handler()).status).toBe(400);
  });

  test.each([404, 429, 500])(
    'preserves upstream failure status %i and retry information',
    async (status) => {
      const response = await tmdbHandler(
        async () => new Response('{}', { status, headers: { 'Retry-After': '30' } }),
      )();
      expect(response.status).toBe(status === 500 ? 502 : status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      if (status === 429) expect(response.headers.get('Retry-After')).toBe('30');
    },
  );

  test('reports cancellation without exposing actor data', async () => {
    const controller = new AbortController();
    const response = await tmdbHandler(async () => {
      controller.abort();
      return new Response(JSON.stringify(personDto));
    })(undefined, controller.signal);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { kind: 'aborted' } });
  });

  test('retains Kitsu person details when the upstream filmography endpoint fails', async () => {
    const activePolicy = policy('kitsu');
    const adapter = new KitsuProvider({
      policy: activePolicy,
      fetchFn: async (url) =>
        url.includes('/voices')
          ? new Response('{}', { status: 500 })
          : new Response(
              JSON.stringify({
                data: {
                  id: '455',
                  attributes: {
                    name: 'Kazuki Yao',
                    description: 'Voice actor',
                    image: { original: 'https://media.kitsu.app/person.jpg' },
                  },
                },
              }),
            ),
    });
    const response = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/people/kitsu/455'),
      {
        indexRepository,
        liveProviders: [adapter],
        policies: { kitsu: activePolicy },
      },
    );
    const { person } = personDetailResponseSchema.parse(await response.json());
    expect(person).toMatchObject({
      name: 'Kazuki Yao',
      biography: 'Voice actor',
      partial: true,
      credits: [],
    });
  });

  test('normalizes and paginates Kitsu voice credits without following provider-controlled URLs', async () => {
    const activePolicy = policy('kitsu');
    const adapter = new KitsuProvider({
      policy: activePolicy,
      fetchFn: async (url) =>
        new Response(
          JSON.stringify(
            url.includes('/voices')
              ? {
                  data: [
                    {
                      relationships: {
                        mediaCharacter: {
                          data: { id: 'mc-1', type: 'mediaCharacters' },
                        },
                      },
                    },
                  ],
                  included: [
                    {
                      id: 'mc-1',
                      type: 'mediaCharacters',
                      relationships: {
                        media: { data: { id: '12', type: 'anime' } },
                        character: { data: { id: 'c-1', type: 'characters' } },
                      },
                    },
                    {
                      id: '12',
                      type: 'anime',
                      attributes: {
                        canonicalTitle: 'One Piece',
                        subtype: 'TV',
                        nsfw: false,
                      },
                    },
                    {
                      id: 'c-1',
                      type: 'characters',
                      attributes: { name: 'Franky' },
                    },
                  ],
                  links: { next: 'https://untrusted.invalid/ignored' },
                }
              : { data: { id: '455', attributes: { name: 'Kazuki Yao' } } },
          ),
        ),
    });
    const result = await adapter.getPersonDetails({
      externalId: '455',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({ partial: false, nextPage: 2 });
    expect(result.data.credits[0]).toMatchObject({
      characters: ['Franky'],
      media: { kind: 'anime' },
    });
  });
});
