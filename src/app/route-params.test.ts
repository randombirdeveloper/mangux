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

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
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
  parseAuthCallbackRouteParams,
  parseDiscoverRouteParams,
  parseHandleParam,
  parseLibraryRouteParams,
  parseMediaIdParam,
  parseResetPasswordRouteParams,
  parseReturnToParam,
  resolveSafeReturnHref,
  returnToParamSchema,
} from './route-params';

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
  it('validates manual add trigger and prefilled title', () => {
    const parsedSchema = libraryParamsSchema.safeParse({
      openManualAdd: '1',
      manualTitle: '  Vagabond  ',
    });
    expect(parsedSchema.success).toBe(true);
    if (parsedSchema.success) {
      expect(parsedSchema.data.openManualAdd).toBe(true);
      expect(parsedSchema.data.manualTitle).toBe('Vagabond');
    }

    expect(
      parseLibraryRouteParams({
        openManualAdd: ['true', 'false'],
        manualTitle: '  Solo Leveling  ',
      }),
    ).toEqual({
      openManualAdd: true,
      manualTitle: 'Solo Leveling',
    });
  });

  it('falls back safely for invalid or missing library params', () => {
    expect(
      parseLibraryRouteParams({
        openManualAdd: 'maybe',
        manualTitle: '   ',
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
