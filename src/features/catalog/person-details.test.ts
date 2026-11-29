import { catalogPersonSchema, type CatalogPerson } from '@/types';
import { PROTOTYPE_CATALOG_DETAILS } from './prototype-data';
import { createPrototypeCatalogRepository } from './prototype-catalog-repository';
import { createRemoteCatalogRepository } from './remote-catalog-repository';
import { mergePersonCredits } from './use-person-details';

function makePerson(): CatalogPerson {
  const detail = PROTOTYPE_CATALOG_DETAILS.find((entry) => entry.cast?.[0]?.personId !== null && entry.cast?.[0]?.personId !== undefined);
  const member = detail?.cast?.[0];
  if (detail === undefined || member === undefined || member.personId === null) throw new Error('Missing cast fixture');
  return {
    id: member.personId, provider: 'prototype', name: member.personName,
    biography: null, birthday: null, deathday: null, birthplace: null, department: null,
    alsoKnownAs: [], profileUrl: member.profileUrl,
    credits: [{ media: detail, characters: [member.characterName ?? 'Role'], episodeCount: member.episodeCount }],
    partial: false, nextPage: null, attribution: detail.attribution,
  };
}

describe('person details repositories and credit identity', () => {
  test('prototype actors open their own works without inventing biography or birth data', async () => {
    const fixture = makePerson();
    const repository = createPrototypeCatalogRepository();
    const { person } = await repository.getPersonDetails({ provider: 'prototype', personId: fixture.id, contentLanguage: 'tr', region: 'TR' });
    expect(catalogPersonSchema.safeParse(person).success).toBe(true);
    expect(person.name).toBe(fixture.name);
    expect(person.biography).toBeNull();
    expect(person.birthday).toBeNull();
    expect(person.credits.some((credit) => credit.media.id === fixture.credits[0]?.media.id)).toBe(true);
    await expect(repository.getPersonDetails({ provider: 'tmdb', personId: fixture.id, contentLanguage: 'tr', region: 'TR' })).rejects.toMatchObject({ appError: { kind: 'notFound' } });
  });

  test('remote requests keep provider, locale, page, and cancellation in the person request', async () => {
    const fixture = makePerson();
    const controller = new AbortController();
    const requests: string[] = [];
    const repository = createRemoteCatalogRepository({
      baseUrl: 'https://catalog.invalid',
      fetchImpl: async (input, init) => {
        requests.push(String(input));
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        return new Response(JSON.stringify({ person: fixture }), { headers: { 'Cache-Control': 'no-store' } });
      },
    });
    const result = await repository.getPersonDetails({ provider: 'prototype', personId: fixture.id, contentLanguage: 'tr', region: 'TR', page: 2, signal: controller.signal });
    expect(result.person.name).toBe(fixture.name);
    const url = new URL(requests[0] ?? '');
    expect(url.pathname).toBe(`/v1/people/prototype/${fixture.id}`);
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('region')).toBe('TR');
    expect(url.searchParams.get('locale')).toBe('tr');
  });

  test('remote rejects a mismatched person identity and malformed actor data', async () => {
    const fixture = makePerson();
    for (const body of [{ person: { ...fixture, id: 'someone-else' } }, { person: { ...fixture, birthday: 'not-a-date' } }]) {
      const repository = createRemoteCatalogRepository({ baseUrl: 'https://catalog.invalid', fetchImpl: async () => new Response(JSON.stringify(body)) });
      await expect(repository.getPersonDetails({ provider: 'prototype', personId: fixture.id, contentLanguage: 'en', region: 'US' })).rejects.toMatchObject({ appError: { kind: 'validation' } });
    }
  });

  test('multiple roles and paginated duplicate works become one card preserving character names', () => {
    const first = makePerson().credits[0];
    if (first === undefined) throw new Error('Missing credit fixture');
    const merged = mergePersonCredits([first, { ...first, characters: ['Another role'] }, first]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.characters).toEqual([...first.characters, 'Another role']);
  });
});
