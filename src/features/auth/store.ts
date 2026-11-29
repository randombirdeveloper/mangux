import { create } from 'zustand';

import { GUEST_SCOPE_ID, createUserScopeId } from '@/features/library';
import type { AppError, AuthStatus } from '@/types';

import { useAgePolicyStore } from './age-policy';

export interface AuthStoreState {
  readonly status: AuthStatus;
  readonly userId: string | null;
  readonly email: string | null;
  readonly rememberMe: boolean;
  readonly activeScopeId: string;
  readonly pendingReturnRoute: string | null;
  readonly pendingGuestMerge: boolean;
  readonly lastAuthError: AppError | null;
  readonly setBooting: () => void;
  readonly setGuest: (options?: {
    readonly rememberMe?: boolean;
    readonly error?: AppError | null;
  }) => void;
  readonly setAuthenticated: (input: {
    readonly userId: string;
    readonly email: string | null;
    readonly rememberMe: boolean;
    readonly pendingGuestMerge?: boolean;
  }) => void;
  readonly setReauthRequired: (error?: AppError | null) => void;
  readonly setRememberMe: (rememberMe: boolean) => void;
  readonly setPendingReturnRoute: (route: string | null) => void;
  readonly setPendingGuestMerge: (pending: boolean) => void;
  readonly setLastAuthError: (error: AppError | null) => void;
  readonly resetAuthStore: () => void;
}

export function resolveScopeIdForUser(userId: string | null): string {
  if (userId === null || userId.trim().length === 0) {
    return GUEST_SCOPE_ID;
  }
  return createUserScopeId(userId);
}

interface AuthStoreData {
  readonly status: AuthStatus;
  readonly userId: string | null;
  readonly email: string | null;
  readonly rememberMe: boolean;
  readonly activeScopeId: string;
  readonly pendingReturnRoute: string | null;
  readonly pendingGuestMerge: boolean;
  readonly lastAuthError: AppError | null;
}

export const INITIAL_AUTH_STATE: AuthStoreData = {
  status: 'booting',
  userId: null,
  email: null,
  rememberMe: false,
  activeScopeId: GUEST_SCOPE_ID,
  pendingReturnRoute: null,
  pendingGuestMerge: false,
  lastAuthError: null,
};

export const useAuthStore = create<AuthStoreState>()((set) => ({
  ...INITIAL_AUTH_STATE,
  setBooting: () =>
    set({
      status: 'booting',
      lastAuthError: null,
    }),
  setGuest: (options) => {
    set((state) => ({
      status: 'guest',
      userId: null,
      email: null,
      rememberMe: options?.rememberMe ?? state.rememberMe,
      activeScopeId: GUEST_SCOPE_ID,
      pendingGuestMerge: false,
      lastAuthError: options?.error !== undefined ? options.error : null,
    }));
    useAgePolicyStore.getState().resetAccountAgePolicy();
  },
  setAuthenticated: (input) =>
    set({
      status: 'authenticated',
      userId: input.userId,
      email: input.email,
      rememberMe: input.rememberMe,
      activeScopeId: resolveScopeIdForUser(input.userId),
      pendingGuestMerge: input.pendingGuestMerge ?? false,
      lastAuthError: null,
    }),
  setReauthRequired: (error) => {
    set({
      status: 'reauthRequired',
      userId: null,
      email: null,
      activeScopeId: GUEST_SCOPE_ID,
      pendingGuestMerge: false,
      lastAuthError: error ?? null,
    });
    useAgePolicyStore.getState().resetAccountAgePolicy();
  },
  setRememberMe: (rememberMe) => set({ rememberMe }),
  setPendingReturnRoute: (pendingReturnRoute) => set({ pendingReturnRoute }),
  setPendingGuestMerge: (pendingGuestMerge) => set({ pendingGuestMerge }),
  setLastAuthError: (lastAuthError) => set({ lastAuthError }),
  resetAuthStore: () => {
    set({ ...INITIAL_AUTH_STATE });
    useAgePolicyStore.getState().resetAccountAgePolicy();
  },
}));
