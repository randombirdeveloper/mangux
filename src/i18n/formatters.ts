import { z } from 'zod';

import type { LocalizedOverviewMap, LocalizedTitleMap, UiLanguage } from '@/types';

export const contentLanguageSchema = z.enum(['tr', 'en', 'original']);
export type ContentLanguage = z.infer<typeof contentLanguageSchema>;

export const discoveryRegionSchema = z.enum(['TR', 'US', 'JP', 'KR', 'GB']);
export type DiscoveryRegion = z.infer<typeof discoveryRegionSchema>;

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
): string {
  const tr = nonEmpty(titles.tr);
  const en = nonEmpty(titles.en);
  const original = nonEmpty(titles.original);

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
