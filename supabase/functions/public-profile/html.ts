export type PublicProfileLocale = 'tr' | 'en';

export interface PublicProfileShowcaseItem {
  readonly mediaId: string;
  readonly title: string;
  readonly kind: 'movie' | 'series' | 'anime' | 'manga' | 'manhwa' | 'manhua';
  readonly posterUrl: string | null;
  readonly position: number;
}

export interface PublicProfileStats {
  readonly totalWatchMinutes: number;
  readonly estimatedWatchMinutes: number;
  readonly watchRuntimeCoverageRatio: number;
  readonly completedMovies: number;
  readonly completedEpisodes: number;
  readonly chaptersRead: number;
  readonly volumesRead: number;
  readonly countsByKind: Readonly<Record<string, number>>;
  readonly averageScoreOutOfTen: number | null;
}

export interface SanitizedPublicProfile {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
  readonly showStats: boolean;
  readonly showShowcase: boolean;
  readonly showcaseItems: readonly PublicProfileShowcaseItem[];
  readonly stats: PublicProfileStats | null;
  readonly attributions: readonly string[];
  readonly updatedAt: string;
}

interface HtmlLabels {
  readonly siteTitle: string;
  readonly showcaseHeading: string;
  readonly statsHeading: string;
  readonly watchMinutesLabel: string;
  readonly moviesLabel: string;
  readonly episodesLabel: string;
  readonly chaptersLabel: string;
  readonly averageScoreLabel: string;
  readonly attributionsHeading: string;
  readonly notFoundTitle: string;
  readonly notFoundHeading: string;
  readonly notFoundBody: string;
  readonly avatarAltSuffix: string;
  readonly posterAltSuffix: string;
}

const LABELS: Readonly<Record<PublicProfileLocale, HtmlLabels>> = {
  tr: {
    siteTitle: 'Mangux Profili',
    showcaseHeading: 'Vitrin',
    statsHeading: 'İstatistikler',
    watchMinutesLabel: 'İzleme süresi (dk)',
    moviesLabel: 'Film',
    episodesLabel: 'Bölüm',
    chaptersLabel: 'Chapter',
    averageScoreLabel: 'Ortalama puan',
    attributionsHeading: 'Kaynak Atıfları',
    notFoundTitle: 'Profil bulunamadı — Mangux',
    notFoundHeading: 'Bu profil görüntülenemiyor',
    notFoundBody: 'Aradığınız profil gizli, kaldırılmış veya mevcut değil.',
    avatarAltSuffix: 'profil görseli',
    posterAltSuffix: 'afişi',
  },
  en: {
    siteTitle: 'Mangux Profile',
    showcaseHeading: 'Showcase',
    statsHeading: 'Statistics',
    watchMinutesLabel: 'Watch time (min)',
    moviesLabel: 'Movies',
    episodesLabel: 'Episodes',
    chaptersLabel: 'Chapters',
    averageScoreLabel: 'Average score',
    attributionsHeading: 'Source Attributions',
    notFoundTitle: 'Profile unavailable — Mangux',
    notFoundHeading: 'This profile is not available',
    notFoundBody: 'The requested profile is private, removed, or does not exist.',
    avatarAltSuffix: 'profile avatar',
    posterAltSuffix: 'poster',
  },
};

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BASE_STYLES = [
  'body{margin:0;padding:24px;background:#0B0B0F;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;line-height:1.5;}',
  'main{max-width:720px;margin:0 auto;}',
  'header{display:flex;align-items:center;gap:16px;border-bottom:1px solid #27272A;padding-bottom:16px;}',
  '.avatar{width:72px;height:72px;border-radius:9999px;object-fit:cover;background:#18181B;}',
  '.handle{color:#A1A1AA;margin:2px 0 0 0;font-size:0.95rem;}',
  '.bio{margin:12px 0 0 0;color:#E4E4E7;}',
  'section{margin-top:24px;}',
  'h1{margin:0;font-size:1.5rem;}',
  'h2{margin:0 0 12px 0;font-size:1.1rem;color:#F43F5E;}',
  '.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;padding:0;list-style:none;margin:0;}',
  '.stat-card{background:#18181B;border:1px solid #27272A;border-radius:12px;padding:12px;}',
  '.stat-label{display:block;font-size:0.8rem;color:#A1A1AA;}',
  '.stat-value{display:block;font-size:1.25rem;font-weight:700;margin-top:4px;}',
  '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:0;list-style:none;margin:0;}',
  '.card{background:#18181B;border:1px solid #27272A;border-radius:12px;overflow:hidden;}',
  '.card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#27272A;}',
  '.card-title{padding:8px;font-size:0.9rem;font-weight:600;}',
  'footer{margin-top:32px;padding-top:12px;border-top:1px solid #27272A;color:#A1A1AA;font-size:0.8rem;}',
].join('');

export function renderPublicProfileHtml(
  profile: SanitizedPublicProfile,
  locale: PublicProfileLocale,
): string {
  const t = LABELS[locale];
  const safeName = escapeHtml(profile.displayName);
  const safeHandle = escapeHtml(profile.handle);
  const safeBio = profile.bio !== null ? `<p class="bio">${escapeHtml(profile.bio)}</p>` : '';
  const avatarHtml =
    profile.avatarUrl !== null
      ? `<img class="avatar" src="${escapeHtml(profile.avatarUrl)}" alt="${safeName} ${escapeHtml(t.avatarAltSuffix)}" width="72" height="72" />`
      : '';

  const statsSection =
    profile.showStats && profile.stats !== null
      ? [
          '<section aria-labelledby="stats-heading">',
          `<h2 id="stats-heading">${escapeHtml(t.statsHeading)}</h2>`,
          '<ul class="stats">',
          `<li class="stat-card"><span class="stat-label">${escapeHtml(t.watchMinutesLabel)}</span><span class="stat-value">${profile.stats.totalWatchMinutes}</span></li>`,
          `<li class="stat-card"><span class="stat-label">${escapeHtml(t.moviesLabel)}</span><span class="stat-value">${profile.stats.completedMovies}</span></li>`,
          `<li class="stat-card"><span class="stat-label">${escapeHtml(t.episodesLabel)}</span><span class="stat-value">${profile.stats.completedEpisodes}</span></li>`,
          `<li class="stat-card"><span class="stat-label">${escapeHtml(t.chaptersLabel)}</span><span class="stat-value">${profile.stats.chaptersRead}</span></li>`,
          profile.stats.averageScoreOutOfTen !== null
            ? `<li class="stat-card"><span class="stat-label">${escapeHtml(t.averageScoreLabel)}</span><span class="stat-value">${profile.stats.averageScoreOutOfTen.toFixed(1)}/10</span></li>`
            : '',
          '</ul>',
          '</section>',
        ].join('')
      : '';

  const showcaseSection =
    profile.showShowcase && profile.showcaseItems.length > 0
      ? [
          '<section aria-labelledby="showcase-heading">',
          `<h2 id="showcase-heading">${escapeHtml(t.showcaseHeading)}</h2>`,
          '<ul class="grid">',
          ...profile.showcaseItems.map((item) => {
            const safeItemTitle = escapeHtml(item.title);
            const poster =
              item.posterUrl !== null
                ? `<img src="${escapeHtml(item.posterUrl)}" alt="${safeItemTitle} ${escapeHtml(t.posterAltSuffix)}" loading="lazy" />`
                : '';
            return `<li class="card">${poster}<div class="card-title">${safeItemTitle}</div></li>`;
          }),
          '</ul>',
          '</section>',
        ].join('')
      : '';

  const attributionsFooter =
    profile.attributions.length > 0
      ? `<footer><p><strong>${escapeHtml(t.attributionsHeading)}:</strong> ${profile.attributions.map(escapeHtml).join(' · ')}</p></footer>`
      : '';

  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="robots" content="noindex, nofollow" />',
    `<title>${safeName} (@${safeHandle}) — ${escapeHtml(t.siteTitle)}</title>`,
    `<style>${BASE_STYLES}</style>`,
    '</head>',
    '<body>',
    '<main>',
    '<header>',
    avatarHtml,
    '<div>',
    `<h1>${safeName}</h1>`,
    `<p class="handle">@${safeHandle}</p>`,
    safeBio,
    '</div>',
    '</header>',
    statsSection,
    showcaseSection,
    attributionsFooter,
    '</main>',
    '</body>',
    '</html>',
  ].join('');
}

export function renderAnonymousNotFoundHtml(locale: PublicProfileLocale): string {
  const t = LABELS[locale];
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="robots" content="noindex, nofollow" />',
    `<title>${escapeHtml(t.notFoundTitle)}</title>`,
    `<style>${BASE_STYLES}</style>`,
    '</head>',
    '<body>',
    '<main role="main">',
    `<h1>${escapeHtml(t.notFoundHeading)}</h1>`,
    `<p class="bio">${escapeHtml(t.notFoundBody)}</p>`,
    '</main>',
    '</body>',
    '</html>',
  ].join('');
}
