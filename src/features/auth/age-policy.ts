import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { createSafeAsyncStorage } from '@/theme/storage';
import type { AuthStatus } from '@/types';

import type { AgePolicySnapshot } from './repository';
import { useAuthStore } from './store';

interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_BIRTH_YEAR = 1900;
const MIN_SANITY_AGE_YEARS = 1;
const ADULT_AGE_YEARS = 18;

function parseCalendarDateParts(raw: string): CalendarDateParts | null {
  const trimmed = raw.trim();
  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < MIN_BIRTH_YEAR || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function getUtcDateParts(date: Date): CalendarDateParts {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function isAfterDate(candidate: CalendarDateParts, reference: CalendarDateParts): boolean {
  if (candidate.year !== reference.year) {
    return candidate.year > reference.year;
  }
  if (candidate.month !== reference.month) {
    return candidate.month > reference.month;
  }
  return candidate.day > reference.day;
}

function computeAgeFromParts(birth: CalendarDateParts, now: CalendarDateParts): number {
  let age = now.year - birth.year;
  if (now.month < birth.month || (now.month === birth.month && now.day < birth.day)) {
    age -= 1;
  }
  return Math.max(0, age);
}

export function parseBirthDateIso(raw: string, now: Date = new Date()): string | null {
  const trimmed = raw.trim();
  const birthParts = parseCalendarDateParts(trimmed);
  if (birthParts === null) {
    return null;
  }
  const nowParts = getUtcDateParts(now);
  if (isAfterDate(birthParts, nowParts)) {
    return null;
  }
  if (computeAgeFromParts(birthParts, nowParts) < MIN_SANITY_AGE_YEARS) {
    return null;
  }
  return trimmed;
}

export function calculateAge(birthDateIso: string, now: Date = new Date()): number {
  const birthParts = parseCalendarDateParts(birthDateIso);
  if (birthParts === null) {
    return 0;
  }
  const nowParts = getUtcDateParts(now);
  if (isAfterDate(birthParts, nowParts)) {
    return 0;
  }
  return computeAgeFromParts(birthParts, nowParts);
}

export function isAdultAge(birthDateIso: string, now: Date = new Date()): boolean {
  if (parseBirthDateIso(birthDateIso, now) === null) {
    return false;
  }
  return calculateAge(birthDateIso, now) >= ADULT_AGE_YEARS;
}

export interface PersistedAgePolicyPreferences {
  readonly guestShowAdultContent: boolean;
  readonly accountBirthDate: string | null;
  readonly accountSafeMode: boolean;
  readonly accountSafeModeLocked: boolean;
  readonly requiresBirthDate: boolean;
}

export interface AgePolicyStoreData extends PersistedAgePolicyPreferences {}

export interface AgePolicyStoreState extends AgePolicyStoreData {
  readonly setGuestShowAdultContent: (show: boolean) => void;
  readonly applyAccountAgePolicy: (snapshot: AgePolicySnapshot) => void;
  readonly resetAccountAgePolicy: () => void;
}

export const INITIAL_AGE_POLICY_STATE: AgePolicyStoreData = {
  guestShowAdultContent: false,
  accountBirthDate: null,
  accountSafeMode: true,
  accountSafeModeLocked: false,
  requiresBirthDate: false,
};

export const AGE_POLICY_STORAGE_KEY = 'mangux.age.policy.v1';

export const useAgePolicyStore = create<AgePolicyStoreState>()(
  persist(
    (set) => ({
      ...INITIAL_AGE_POLICY_STATE,
      setGuestShowAdultContent: (guestShowAdultContent) => set({ guestShowAdultContent }),
      applyAccountAgePolicy: (snapshot) =>
        set({
          accountBirthDate: snapshot.birthDate,
          accountSafeMode: snapshot.safeModeLocked ? true : snapshot.safeMode,
          accountSafeModeLocked: snapshot.safeModeLocked,
          requiresBirthDate: snapshot.requiresBirthDate,
        }),
      resetAccountAgePolicy: () =>
        set({
          accountBirthDate: null,
          accountSafeMode: true,
          accountSafeModeLocked: false,
          requiresBirthDate: false,
        }),
    }),
    {
      name: AGE_POLICY_STORAGE_KEY,
      storage: createJSONStorage(() => createSafeAsyncStorage()),
      partialize: (state): PersistedAgePolicyPreferences => ({
        guestShowAdultContent: state.guestShowAdultContent,
        accountBirthDate: state.accountBirthDate,
        accountSafeMode: state.accountSafeMode,
        accountSafeModeLocked: state.accountSafeModeLocked,
        requiresBirthDate: state.requiresBirthDate,
      }),
    },
  ),
);

export interface ResolveEffectiveSafeModeInput {
  readonly authStatus: AuthStatus;
  readonly guestShowAdultContent: boolean;
  readonly accountSafeMode: boolean;
  readonly accountSafeModeLocked: boolean;
}

export function resolveEffectiveSafeMode(input: ResolveEffectiveSafeModeInput): boolean {
  if (input.authStatus === 'authenticated') {
    return input.accountSafeModeLocked ? true : input.accountSafeMode;
  }
  return !input.guestShowAdultContent;
}

export function useEffectiveSafeMode(): boolean {
  const authStatus = useAuthStore((state) => state.status);
  const guestShowAdultContent = useAgePolicyStore((state) => state.guestShowAdultContent);
  const accountSafeMode = useAgePolicyStore((state) => state.accountSafeMode);
  const accountSafeModeLocked = useAgePolicyStore((state) => state.accountSafeModeLocked);

  return resolveEffectiveSafeMode({
    authStatus,
    guestShowAdultContent,
    accountSafeMode,
    accountSafeModeLocked,
  });
}
