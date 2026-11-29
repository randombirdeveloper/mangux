import { z } from 'zod';

import type { LocalizedOverviewMap, LocalizedTitleMap, MediaKind, UiLanguage } from '@/types';

export const contentLanguageSchema = z.enum(['tr', 'en', 'original']);
export type ContentLanguage = z.infer<typeof contentLanguageSchema>;

export const discoveryRegionSchema = z.enum(['TR', 'US', 'JP', 'KR', 'GB']);
export type DiscoveryRegion = z.infer<typeof discoveryRegionSchema>;

const LATIN_LETTER_PATTERN = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF\u0100-\u017E]/;
const CJK_OR_HANGUL_PATTERN = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\u3040-\u30FF\u4E00-\u9FFF]/;

export function isLatinScriptTitle(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return LATIN_LETTER_PATTERN.test(trimmed) && !CJK_OR_HANGUL_PATTERN.test(trimmed);
}

function isMangaFamilyKind(kind: MediaKind | undefined): boolean {
  return kind === 'manga' || kind === 'manhwa' || kind === 'manhua';
}

function asLatinTitle(value: string | null): string | null {
  return value !== null && isLatinScriptTitle(value) ? value : null;
}

function firstLatinAlias(aliases: readonly string[] | undefined): string | null {
  if (aliases === undefined) {
    return null;
  }
  for (const alias of aliases) {
    const trimmed = alias.trim();
    if (trimmed.length > 0 && isLatinScriptTitle(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

function toBcp47Locale(locale: UiLanguage): string {
  return locale === 'tr' ? 'tr-TR' : 'en-US';
}

export function formatLocalizedNumber(
  value: number,
  locale: UiLanguage,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(toBcp47Locale(locale), options).format(value);
}

export function formatLocalizedDate(
  dateInput: string | Date,
  locale: UiLanguage,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    return typeof dateInput === 'string' ? dateInput : '';
  }
  const formatOptions: Intl.DateTimeFormatOptions = options ?? {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  };
  return new Intl.DateTimeFormat(toBcp47Locale(locale), formatOptions).format(date);
}

export function formatDurationMinutes(minutes: number, locale: UiLanguage): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainingMinutes = safeMinutes % 60;
  const hourUnit = locale === 'tr' ? 'sa' : 'h';
  const minuteUnit = locale === 'tr' ? 'dk' : 'm';

  if (hours === 0) {
    const formattedMinutes = formatLocalizedNumber(remainingMinutes, locale);
    return locale === 'tr'
      ? `${formattedMinutes} ${minuteUnit}`
      : `${formattedMinutes}${minuteUnit}`;
  }
  const formattedHours = formatLocalizedNumber(hours, locale);
  if (remainingMinutes === 0) {
    return locale === 'tr'
      ? `${formattedHours} ${hourUnit}`
      : `${formattedHours}${hourUnit}`;
  }
  const formattedMinutes = formatLocalizedNumber(remainingMinutes, locale);
  return locale === 'tr'
    ? `${formattedHours} ${hourUnit} ${formattedMinutes} ${minuteUnit}`
    : `${formattedHours}${hourUnit} ${formattedMinutes}${minuteUnit}`;
}

function nonEmpty(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveMediaTitle(
  titles: LocalizedTitleMap,
  contentLanguage: ContentLanguage,
  options?: {
    readonly kind?: MediaKind | undefined;
    readonly aliases?: readonly string[] | undefined;
  },
): string {
  const tr = nonEmpty(titles.tr);
  const en = nonEmpty(titles.en);
  const original = nonEmpty(titles.original);

  if (isMangaFamilyKind(options?.kind)) {
    const latinOriginal = asLatinTitle(original);
    const latinAlias = firstLatinAlias(options?.aliases);
    const latinEn = asLatinTitle(en);

    if (contentLanguage === 'original') {
      return latinOriginal ?? latinAlias ?? latinEn ?? en ?? tr ?? original ?? titles.original;
    }
    const preferredTr =
      contentLanguage === 'tr'
        ? (asLatinTitle(tr) ?? (tr !== null && !CJK_OR_HANGUL_PATTERN.test(tr) ? tr : null))
        : null;
    return (
      preferredTr ??
      latinEn ??
      en ??
      latinOriginal ??
      latinAlias ??
      tr ??
      original ??
      titles.original
    );
  }

  if (contentLanguage === 'original') {
    return original ?? en ?? tr ?? titles.original;
  }
  if (contentLanguage === 'tr') {
    return tr ?? original ?? en ?? titles.original;
  }
  return en ?? original ?? tr ?? titles.original;
}

export function resolveMediaOverview(
  overview: LocalizedOverviewMap,
  contentLanguage: ContentLanguage,
  uiLanguage: UiLanguage = 'en',
): string | null {
  const tr = nonEmpty(overview.tr);
  const en = nonEmpty(overview.en);
  const preferred = contentLanguage === 'original' ? uiLanguage : contentLanguage;
  if (preferred === 'tr') {
    return tr ?? en;
  }
  return en ?? tr;
}
