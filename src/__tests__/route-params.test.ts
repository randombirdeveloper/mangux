jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  Platform: {
    OS: 'ios',
  },
  StyleSheet: {
    create: <T,>(styles: T): T => styles,
    absoluteFill: {},
  },
  Share: {
    share: jest.fn(async () => ({ action: 'sharedAction' })),
  },
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: jest.fn(() => ({})),
  useSharedValue: jest.fn((v: number) => ({ value: v })),
  withRepeat: jest.fn((v: unknown) => v),
  withTiming: jest.fn((v: unknown) => v),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ top: 0, right: 0, bottom: 0, left: 0 })),
}));

jest.mock('@expo/vector-icons/Ionicons', () => ({
  __esModule: true, default: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    canGoBack: () => false,
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
  })),
}));

import {
  authCallbackRouteParamsSchema,
  buildAuthCallbackRedirectUrl,
  discoverParamsSchema,
  firstParam,
  handleParamSchema,
  libraryParamsSchema,
  mediaIdParamSchema,
  newTierBoardParamsSchema,
  parseAuthCallbackRouteParams,
  parseDiscoverRouteParams,
  parseHandleParam,
  parseLibraryRouteParams,
  parseMediaIdParam,
  parsePersonRouteParams,
  parseNewTierBoardRouteParams,
  parseResetPasswordRouteParams,
  parseReturnToParam,
  parseShareIdParam,
  parseTierBoardIdParam,
  parseUuidParam,
  resolveSafeReturnHref,
  returnToParamSchema,
  uuidParamSchema,
} from '../app/route-params';

describe('firstParam', () => {
  it('returns string values as-is', () => {
    expect(firstParam('abc')).toBe('abc');
  });

  it('returns the first element for array params', () => {
    expect(firstParam(['first', 'second'])).toBe('first');
  });

  it('returns undefined for empty arrays and undefined', () => {
    expect(firstParam([])).toBeUndefined();
    expect(firstParam(undefined)).toBeUndefined();
  });
});

describe('mediaIdParamSchema and parseMediaIdParam', () => {
  test('person routes validate the provider namespace and its identifier', () => {
    expect(parsePersonRouteParams({ provider: 'tmdb', id: '17419' })).toEqual({ provider: 'tmdb', personId: '17419' });
    expect(parsePersonRouteParams({ provider: 'prototype', id: 'proto-person-101' })).toEqual({ provider: 'prototype', personId: 'proto-person-101' });
    expect(parsePersonRouteParams({ provider: 'kitsu', id: '455' })).toEqual({ provider: 'kitsu', personId: '455' });
    for (const id of ['../17419', '0', '-2', '1.5', '001', 'tmdb:17419', 'https://evil.invalid']) {
      expect(parsePersonRouteParams({ provider: 'tmdb', id })).toBeNull();
    }
    expect(parsePersonRouteParams({ provider: 'imdb', id: '17419' })).toBeNull();
    expect(parsePersonRouteParams({})).toBeNull();
  });
  it('accepts prototype, UUID, and manual media IDs', () => {
    expect(mediaIdParamSchema.safeParse('proto-movie-istanbul-100').success).toBe(true);
    expect(mediaIdParamSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success).toBe(true);
    expect(mediaIdParamSchema.safeParse('manual:custom_01.v2').success).toBe(true);
    expect(parseMediaIdParam(['  proto-anime-1  ', 'ignored'])).toBe('proto-anime-1');
  });

  it('rejects empty, malformed, path-traversal, and oversized IDs', () => {
    expect(parseMediaIdParam(undefined)).toBeNull();
    expect(parseMediaIdParam('')).toBeNull();
    expect(parseMediaIdParam('   ')).toBeNull();
    expect(parseMediaIdParam('../secret')).toBeNull();
    expect(parseMediaIdParam('foo..bar')).toBeNull();
    expect(parseMediaIdParam('media/nested')).toBeNull();
    expect(parseMediaIdParam('id with spaces')).toBeNull();
    expect(parseMediaIdParam('id?x=1')).toBeNull();
    expect(parseMediaIdParam('a'.repeat(129))).toBeNull();
  });
});

describe('handleParamSchema and parseHandleParam', () => {
  it('normalizes and validates handles from routes and deep links', () => {
    expect(parseHandleParam('Syrox_01')).toBe('syrox_01');
    expect(parseHandleParam('@Manga-Fan')).toBe('manga-fan');
    expect(parseHandleParam(['@Valid_User', 'other'])).toBe('valid_user');
  });

  it('rejects reserved, malformed, short, or missing handles', () => {
    expect(handleParamSchema.safeParse('admin').success).toBe(false);
    expect(handleParamSchema.safeParse('settings').success).toBe(false);
    expect(handleParamSchema.safeParse('profile').success).toBe(false);
    expect(handleParamSchema.safeParse('ab').success).toBe(false);
    expect(handleParamSchema.safeParse('a'.repeat(33)).success).toBe(false);
    expect(parseHandleParam('bad/handle')).toBeNull();
    expect(parseHandleParam('bad handle')).toBeNull();
    expect(parseHandleParam('../etc')).toBeNull();
    expect(parseHandleParam(undefined)).toBeNull();
  });
});

describe('discoverParamsSchema and parseDiscoverRouteParams', () => {
  it('validates category and sort parameters', () => {
    expect(discoverParamsSchema.safeParse({ category: 'anime', sort: 'trending' }).success).toBe(
      true,
    );
    expect(discoverParamsSchema.safeParse({ category: 'invalid' }).success).toBe(false);
    expect(discoverParamsSchema.safeParse({ sort: 'random' }).success).toBe(false);
  });

  it('gracefully drops only invalid fields while keeping valid ones', () => {
    expect(
      parseDiscoverRouteParams({
        category: ['manga', 'movie'],
        sort: 'not-a-sort',
      }),
    ).toEqual({
      category: 'manga',
    });

    expect(
      parseDiscoverRouteParams({
        category: 'bogus',
        sort: 'topRated',
      }),
    ).toEqual({
      sort: 'topRated',
    });

    expect(parseDiscoverRouteParams({})).toEqual({});
  });
});

describe('libraryParamsSchema and parseLibraryRouteParams', () => {
  it('validates manual add trigger, prefilled title, and manualNonce', () => {
    const parsedSchema = libraryParamsSchema.safeParse({
      openManualAdd: '1',
      manualTitle: '  Vagabond  ',
      manualNonce: 'nonce-1',
    });
    expect(parsedSchema.success).toBe(true);
    if (parsedSchema.success) {
      expect(parsedSchema.data.openManualAdd).toBe(true);
      expect(parsedSchema.data.manualTitle).toBe('Vagabond');
      expect(parsedSchema.data.manualNonce).toBe('nonce-1');
    }

    expect(
      parseLibraryRouteParams({
        openManualAdd: ['true', 'false'],
        manualTitle: '  Solo Leveling  ',
        manualNonce: '  1700000000-2  ',
      }),
    ).toEqual({
      openManualAdd: true,
      manualTitle: 'Solo Leveling',
      manualNonce: '1700000000-2',
    });
  });

  it('falls back safely for invalid or missing library params', () => {
    expect(
      parseLibraryRouteParams({
        openManualAdd: 'maybe',
        manualTitle: '   ',
        manualNonce: '\u0000bad',
      }),
    ).toEqual({
      openManualAdd: false,
    });

    expect(
      parseLibraryRouteParams({
        openManualAdd: '0',
        manualTitle: 'bad\u0000title',
      }),
    ).toEqual({
      openManualAdd: false,
    });
  });
});

describe('returnToParamSchema and resolveSafeReturnHref', () => {
  it('accepts safe internal routes and resolves typed Href targets', () => {
    expect(returnToParamSchema.safeParse('/library').success).toBe(true);
    expect(parseReturnToParam(['/profile/settings', '/ignored'])).toBe('/profile/settings');
    expect(resolveSafeReturnHref('/')).toBe('/');
    expect(resolveSafeReturnHref('/(tabs)/library')).toBe('/library');
    expect(resolveSafeReturnHref('/discover?category=anime')).toBe('/discover');
    expect(resolveSafeReturnHref('/profile/settings')).toBe('/profile/settings');
    expect(resolveSafeReturnHref('/profile/statistics')).toBe('/profile/statistics');
    expect(resolveSafeReturnHref('/media/proto-movie-istanbul-100')).toEqual({
      pathname: '/media/[id]',
      params: { id: 'proto-movie-istanbul-100' },
    });
    expect(resolveSafeReturnHref('/u/@Anime_Watcher')).toEqual({
      pathname: '/u/[handle]',
      params: { handle: 'anime_watcher' },
    });
  });

  it('rejects external URLs, open redirects, auth loops, and invalid targets', () => {
    expect(parseReturnToParam('https://evil.example/phish')).toBeUndefined();
    expect(parseReturnToParam('//evil.example/phish')).toBeUndefined();
    expect(parseReturnToParam('javascript:alert(1)')).toBeUndefined();
    expect(parseReturnToParam('profile/settings')).toBeUndefined();
    expect(parseReturnToParam('/profile\\settings')).toBeUndefined();
    expect(parseReturnToParam('/profile\n/evil')).toBeUndefined();

    expect(resolveSafeReturnHref('https://evil.example')).toBe('/');
    expect(resolveSafeReturnHref('//evil.example')).toBe('/');
    expect(resolveSafeReturnHref('/auth/sign-in')).toBe('/');
    expect(resolveSafeReturnHref('/auth/callback')).toBe('/');
    expect(resolveSafeReturnHref('/media/../secret')).toBe('/');
    expect(resolveSafeReturnHref('/u/admin')).toBe('/');
    expect(resolveSafeReturnHref('/unknown-page')).toBe('/');
    expect(resolveSafeReturnHref(null)).toBe('/');
  });
});

describe('authCallbackRouteParamsSchema and parseAuthCallbackRouteParams', () => {
  it('preserves valid callback parameters and sanitizes returnTo', () => {
    const schemaResult = authCallbackRouteParamsSchema.safeParse({
      type: 'signup',
      code: 'pkce-code-123',
      returnTo: '/library',
    });
    expect(schemaResult.success).toBe(true);
    if (schemaResult.success) {
      expect(schemaResult.data.returnTo).toBe('/library');
      expect(schemaResult.data.code).toBe('pkce-code-123');
    }

    expect(
      parseAuthCallbackRouteParams({
        type: ['recovery', 'signup'],
        token_hash: 'hash-abc',
        returnTo: 'https://evil.example',
      }),
    ).toEqual({
      type: 'recovery',
      token_hash: 'hash-abc',
    });
  });
});

describe('parseResetPasswordRouteParams and buildAuthCallbackRedirectUrl', () => {
  it('parses reset password mode with safe fallback to request', () => {
    expect(parseResetPasswordRouteParams({ mode: 'update' })).toEqual({ mode: 'update' });
    expect(parseResetPasswordRouteParams({ mode: ['request'] })).toEqual({ mode: 'request' });
    expect(parseResetPasswordRouteParams({ mode: 'unknown' })).toEqual({ mode: 'request' });
    expect(parseResetPasswordRouteParams({})).toEqual({ mode: 'request' });
  });

  it('builds auth callback redirect URLs with sanitized returnTo', () => {
    expect(buildAuthCallbackRedirectUrl()).toBe('https://mangux.app/auth/callback');
    expect(buildAuthCallbackRedirectUrl('/profile')).toBe(
      'https://mangux.app/auth/callback?returnTo=%2Fprofile',
    );
    expect(buildAuthCallbackRedirectUrl('https://evil.example')).toBe(
      'https://mangux.app/auth/callback',
    );
  });
});

describe('tier list UUID and route param parsers', () => {
  const validUuid = '550e8400-e29b-41d4-a716-446655440000';
  const validUpperUuid = '550E8400-E29B-41D4-A716-446655440000';

  it('validates strict UUID params for board IDs and share IDs', () => {
    expect(uuidParamSchema.safeParse(validUuid).success).toBe(true);
    expect(parseUuidParam([`  ${validUpperUuid}  `, 'ignored'])).toBe(validUpperUuid);
    expect(parseTierBoardIdParam(validUuid)).toBe(validUuid);
    expect(parseShareIdParam(validUuid)).toBe(validUuid);

    expect(parseUuidParam(undefined)).toBeNull();
    expect(parseUuidParam('')).toBeNull();
    expect(parseUuidParam('not-a-uuid')).toBeNull();
    expect(parseUuidParam(`${validUuid}-extra`)).toBeNull();
    expect(parseTierBoardIdParam('../550e8400-e29b-41d4-a716-446655440000')).toBeNull();
    expect(parseShareIdParam('proto-movie-istanbul-100')).toBeNull();
  });

  it('parses new tier board route params and drops invalid fields gracefully', () => {
    expect(
      newTierBoardParamsSchema.safeParse({
        kind: 'template',
        fromBoardId: validUuid,
      }).success,
    ).toBe(true);

    expect(
      parseNewTierBoardRouteParams({
        kind: ['template', 'list'],
        fromBoardId: `  ${validUuid} `,
      }),
    ).toEqual({
      kind: 'template',
      fromBoardId: validUuid,
    });

    expect(
      parseNewTierBoardRouteParams({
        kind: 'invalid-kind',
        fromBoardId: 'not-a-uuid',
      }),
    ).toEqual({});
  });

  it('resolves safe return hrefs for tier list and template routes while rejecting malformed segments', () => {
    expect(resolveSafeReturnHref('/tier-lists')).toBe('/tier-lists');
    expect(resolveSafeReturnHref('/tier-lists/new?kind=template')).toBe('/tier-lists/new');
    expect(resolveSafeReturnHref(`/tier-lists/${validUuid}`)).toEqual({
      pathname: '/tier-lists/[id]',
      params: { id: validUuid },
    });
    expect(resolveSafeReturnHref(`/tier-lists/${validUuid}/edit`)).toEqual({
      pathname: '/tier-lists/[id]/edit',
      params: { id: validUuid },
    });
    expect(resolveSafeReturnHref(`/tier-templates/${validUuid}/edit`)).toEqual({
      pathname: '/tier-templates/[id]/edit',
      params: { id: validUuid },
    });
    expect(resolveSafeReturnHref(`/t/${validUuid}`)).toEqual({
      pathname: '/t/[shareId]',
      params: { shareId: validUuid },
    });
    expect(resolveSafeReturnHref(`/templates/${validUuid}`)).toEqual({
      pathname: '/templates/[shareId]',
      params: { shareId: validUuid },
    });

    expect(resolveSafeReturnHref('/tier-lists/not-a-uuid')).toBe('/');
    expect(resolveSafeReturnHref(`/tier-lists/${validUuid}/extra`)).toBe('/');
    expect(resolveSafeReturnHref(`/tier-templates/${validUuid}`)).toBe('/');
    expect(resolveSafeReturnHref('/t/not-a-uuid')).toBe('/');
    expect(resolveSafeReturnHref('/templates/not-a-uuid')).toBe('/');
    expect(resolveSafeReturnHref(`/t/${validUuid}/nested`)).toBe('/');
  });
});
