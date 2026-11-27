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

export interface PublicProfileTierPin {
  readonly shareId: string;
  readonly kind: 'list' | 'template';
  readonly title: string;
  readonly version: number;
  readonly position: number;
}

export interface SanitizedPublicProfile {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
  readonly showStats: boolean;
  readonly showShowcase: boolean;
  readonly showcaseItems: readonly PublicProfileShowcaseItem[];
  readonly pinnedTierBoards?: readonly PublicProfileTierPin[] | undefined;
  readonly stats: PublicProfileStats | null;
  readonly attributions: readonly string[];
  readonly updatedAt: string;
}

interface HtmlLabels {
  readonly siteTitle: string;
  readonly showcaseHeading: string;
  readonly pinnedTiersHeading: string;
  readonly tierListBadge: string;
  readonly tierTemplateBadge: string;
  readonly statsHeading: string;
  readonly watchMinutesLabel: string;
  readonly moviesLabel: string;
  readonly episodesLabel: string;
  readonly chaptersLabel: string;
  readonly volumesLabel: string;
  readonly averageScoreLabel: string;
  readonly runtimeCoverageLabel: string;
  readonly estimatedMinutesLabel: string;
  readonly kindsHeading: string;
  readonly kindLabels: Readonly<Record<string, string>>;
  readonly attributionsHeading: string;
  readonly notFoundTitle: string;
  readonly notFoundHeading: string;
  readonly notFoundBody: string;
  readonly avatarAltSuffix: string;
  readonly posterAltSuffix: string;
  readonly deleteTitle: string;
  readonly deleteHeading: string;
  readonly deleteIntro: string;
  readonly deleteTokenHeading: string;
  readonly deleteStatusHeading: string;
  readonly deleteJwtLabel: string;
  readonly deleteConfirmLabel: string;
  readonly deleteSubmitLabel: string;
  readonly deleteStatusTokenLabel: string;
  readonly deleteStatusButtonLabel: string;
}

const LABELS: Readonly<Record<PublicProfileLocale, HtmlLabels>> = {
  tr: {
    siteTitle: 'Mangux Profili',
    showcaseHeading: 'Vitrin',
    pinnedTiersHeading: 'Sabitlenen Tier Listeleri',
    tierListBadge: 'Tier Listesi',
    tierTemplateBadge: 'Şablon',
    statsHeading: 'İstatistikler',
    watchMinutesLabel: 'İzleme süresi (dk)',
    moviesLabel: 'Film',
    episodesLabel: 'Bölüm',
    chaptersLabel: 'Chapter',
    volumesLabel: 'Cilt',
    averageScoreLabel: 'Ortalama puan',
    runtimeCoverageLabel: 'Süre kapsama oranı',
    estimatedMinutesLabel: 'Tahmini süre (dk)',
    kindsHeading: 'Tür Dağılımı',
    kindLabels: {
      movie: 'Film',
      series: 'Dizi',
      anime: 'Anime',
      manga: 'Manga',
      manhwa: 'Manhwa',
      manhua: 'Manhua',
    },
    attributionsHeading: 'Kaynak Atıfları',
    notFoundTitle: 'Profil bulunamadı — Mangux',
    notFoundHeading: 'Bu profil görüntülenemiyor',
    notFoundBody: 'Aradığınız profil gizli, kaldırılmış veya mevcut değil.',
    avatarAltSuffix: 'profil görseli',
    posterAltSuffix: 'afişi',
    deleteTitle: 'Hesap Silme — Mangux',
    deleteHeading: 'Mangux Hesabını Sil',
    deleteIntro:
      'Hesap silme talebi genel profilinizi hemen kapatır ve kalıcı silme kuyruğunu başlatır. Onaylamak için oturum belirtecinizle birlikte DELETE yazın.',
    deleteTokenHeading: 'Silme Talebi Oluştur',
    deleteStatusHeading: 'Silme Durumunu Sorgula',
    deleteJwtLabel: 'Oturum Erişim Belirteci (Bearer JWT)',
    deleteConfirmLabel: 'Onay metni (DELETE yazın)',
    deleteSubmitLabel: 'Hesabımı Sil',
    deleteStatusTokenLabel: 'Durum Belirteci',
    deleteStatusButtonLabel: 'Durumu Kontrol Et',
  },
  en: {
    siteTitle: 'Mangux Profile',
    showcaseHeading: 'Showcase',
    pinnedTiersHeading: 'Pinned Tier Lists',
    tierListBadge: 'Tier List',
    tierTemplateBadge: 'Template',
    statsHeading: 'Statistics',
    watchMinutesLabel: 'Watch time (min)',
    moviesLabel: 'Movies',
    episodesLabel: 'Episodes',
    chaptersLabel: 'Chapters',
    volumesLabel: 'Volumes',
    averageScoreLabel: 'Average score',
    runtimeCoverageLabel: 'Runtime coverage',
    estimatedMinutesLabel: 'Estimated runtime (min)',
    kindsHeading: 'Library Breakdown',
    kindLabels: {
      movie: 'Movies',
      series: 'Series',
      anime: 'Anime',
      manga: 'Manga',
      manhwa: 'Manhwa',
      manhua: 'Manhua',
    },
    attributionsHeading: 'Source Attributions',
    notFoundTitle: 'Profile unavailable — Mangux',
    notFoundHeading: 'This profile is not available',
    notFoundBody: 'The requested profile is private, removed, or does not exist.',
    avatarAltSuffix: 'profile avatar',
    posterAltSuffix: 'poster',
    deleteTitle: 'Account Deletion — Mangux',
    deleteHeading: 'Delete Mangux Account',
    deleteIntro:
      'Requesting account deletion immediately closes your public profile and queues permanent account erasure. Enter your session token and type DELETE to confirm.',
    deleteTokenHeading: 'Request Account Deletion',
    deleteStatusHeading: 'Check Deletion Status',
    deleteJwtLabel: 'Session Access Token (Bearer JWT)',
    deleteConfirmLabel: 'Confirmation (type DELETE)',
    deleteSubmitLabel: 'Delete My Account',
    deleteStatusTokenLabel: 'Status Token',
    deleteStatusButtonLabel: 'Check Status',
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

function extractInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return 'M';
  }
  const firstChar = parts[0]?.charAt(0) ?? 'M';
  const secondChar = parts.length > 1 ? (parts[1]?.charAt(0) ?? '') : '';
  return `${firstChar}${secondChar}`.toUpperCase();
}

const BASE_STYLES = [
  'body{margin:0;padding:24px;background:#0B0B0F;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;line-height:1.5;}',
  'main{max-width:720px;margin:0 auto;}',
  'header{display:flex;align-items:center;gap:16px;border-bottom:1px solid #27272A;padding-bottom:16px;}',
  '.avatar{width:72px;height:72px;border-radius:9999px;object-fit:cover;background:#18181B;flex-shrink:0;}',
  '.avatar-fallback{display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1.35rem;border:1px solid #27272A;color:#F8FAFC;}',
  '.handle{color:#A1A1AA;margin:2px 0 0 0;font-size:0.95rem;}',
  '.bio{margin:12px 0 0 0;color:#E4E4E7;}',
  'section{margin-top:24px;}',
  'h1{margin:0;font-size:1.5rem;}',
  'h2{margin:0 0 12px 0;font-size:1.1rem;color:#F43F5E;}',
  '.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;padding:0;list-style:none;margin:0;}',
  '.stat-card{background:#18181B;border:1px solid #27272A;border-radius:12px;padding:12px;}',
  '.stat-label{display:block;font-size:0.8rem;color:#A1A1AA;}',
  '.stat-value{display:block;font-size:1.25rem;font-weight:700;margin-top:4px;}',
  '.stat-note{margin:10px 0 0 0;color:#A1A1AA;font-size:0.85rem;}',
  '.kind-list{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:12px 0 0 0;}',
  '.kind-chip{background:#18181B;border:1px solid #27272A;border-radius:9999px;padding:4px 12px;font-size:0.85rem;color:#E4E4E7;}',
  '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:0;list-style:none;margin:0;}',
  '.card{background:#18181B;border:1px solid #27272A;border-radius:12px;overflow:hidden;}',
  '.card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#27272A;}',
  '.card-title{padding:8px;font-size:0.9rem;font-weight:600;}',
  '.panel{background:#18181B;border:1px solid #27272A;border-radius:12px;padding:16px;margin-top:16px;}',
  '.field{display:flex;flex-direction:column;gap:6px;margin-bottom:12px;}',
  '.field label{font-size:0.85rem;color:#D4D4D8;}',
  '.field input{padding:10px;border-radius:8px;border:1px solid #3F3F46;background:#09090B;color:#F8FAFC;font-size:0.95rem;}',
  'button{background:#E11D48;color:#FFFFFF;border:none;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer;}',
  'pre{background:#09090B;border:1px solid #27272A;border-radius:8px;padding:12px;overflow:auto;font-size:0.85rem;color:#E4E4E7;}',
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
  const initials = escapeHtml(extractInitials(profile.displayName));
  const avatarHtml =
    profile.avatarUrl !== null
      ? `<img class="avatar" src="${escapeHtml(profile.avatarUrl)}" alt="${safeName} ${escapeHtml(t.avatarAltSuffix)}" width="72" height="72" />`
      : `<div class="avatar avatar-fallback" aria-label="${safeName} ${escapeHtml(t.avatarAltSuffix)}">${initials}</div>`;

  let statsSection = '';
  if (profile.showStats && profile.stats !== null) {
    const coveragePct = Math.round(profile.stats.watchRuntimeCoverageRatio * 100);
    const kindEntries = Object.entries(profile.stats.countsByKind)
      .filter((entry) => entry[1] > 0)
      .map(([kind, count]) => {
        const label = t.kindLabels[kind] ?? kind;
        return `<li class="kind-chip">${escapeHtml(label)}: ${count}</li>`;
      });

    const kindListHtml =
      kindEntries.length > 0
        ? `<ul class="kind-list" aria-label="${escapeHtml(t.kindsHeading)}">${kindEntries.join('')}</ul>`
        : '';

    const runtimeNote =
      profile.stats.estimatedWatchMinutes > 0 || profile.stats.watchRuntimeCoverageRatio < 1
        ? `<p class="stat-note">${escapeHtml(t.runtimeCoverageLabel)}: ${coveragePct}% · ${escapeHtml(t.estimatedMinutesLabel)}: ${profile.stats.estimatedWatchMinutes}</p>`
        : `<p class="stat-note">${escapeHtml(t.runtimeCoverageLabel)}: ${coveragePct}%</p>`;

    statsSection = [
      '<section aria-labelledby="stats-heading">',
      `<h2 id="stats-heading">${escapeHtml(t.statsHeading)}</h2>`,
      '<ul class="stats">',
      `<li class="stat-card"><span class="stat-label">${escapeHtml(t.watchMinutesLabel)}</span><span class="stat-value">${profile.stats.totalWatchMinutes}</span></li>`,
      `<li class="stat-card"><span class="stat-label">${escapeHtml(t.moviesLabel)}</span><span class="stat-value">${profile.stats.completedMovies}</span></li>`,
      `<li class="stat-card"><span class="stat-label">${escapeHtml(t.episodesLabel)}</span><span class="stat-value">${profile.stats.completedEpisodes}</span></li>`,
      `<li class="stat-card"><span class="stat-label">${escapeHtml(t.chaptersLabel)}</span><span class="stat-value">${profile.stats.chaptersRead}</span></li>`,
      `<li class="stat-card"><span class="stat-label">${escapeHtml(t.volumesLabel)}</span><span class="stat-value">${profile.stats.volumesRead}</span></li>`,
      profile.stats.averageScoreOutOfTen !== null
        ? `<li class="stat-card"><span class="stat-label">${escapeHtml(t.averageScoreLabel)}</span><span class="stat-value">${profile.stats.averageScoreOutOfTen.toFixed(1)}/10</span></li>`
        : '',
      '</ul>',
      runtimeNote,
      kindListHtml,
      '</section>',
    ].join('');
  }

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

  const pinnedTiers = profile.pinnedTierBoards ?? [];
  const pinnedTiersSection =
    pinnedTiers.length > 0
      ? [
          '<section aria-labelledby="pinned-tiers-heading">',
          `<h2 id="pinned-tiers-heading">${escapeHtml(t.pinnedTiersHeading)}</h2>`,
          '<ul class="kind-list">',
          ...pinnedTiers.map((pin) => {
            const href =
              pin.kind === 'template'
                ? `/templates/${encodeURIComponent(pin.shareId)}`
                : `/t/${encodeURIComponent(pin.shareId)}`;
            const badge = pin.kind === 'template' ? t.tierTemplateBadge : t.tierListBadge;
            return `<li class="stat-card"><a href="${href}" style="color:#F8FAFC;text-decoration:none;display:block;"><span class="stat-label">${escapeHtml(badge)}</span><span class="stat-value" style="font-size:1rem;">${escapeHtml(pin.title)}</span></a></li>`;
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
    pinnedTiersSection,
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

export function renderDeleteAccountHtml(locale: PublicProfileLocale): string {
  const t = LABELS[locale];
  const scriptBody = [
    'document.getElementById("delete-form").addEventListener("submit",async function(e){',
    'e.preventDefault();',
    'var jwt=document.getElementById("jwt-input").value.trim();',
    'var conf=document.getElementById("confirm-input").value.trim();',
    'var out=document.getElementById("delete-output");',
    'var res=await fetch("v1/account-deletion",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+jwt},body:JSON.stringify({confirmation:conf})});',
    'out.textContent=await res.text();',
    '});',
    'document.getElementById("status-form").addEventListener("submit",async function(e){',
    'e.preventDefault();',
    'var tok=document.getElementById("token-input").value.trim();',
    'var out=document.getElementById("status-output");',
    'var res=await fetch("v1/account-deletion/status?token="+encodeURIComponent(tok));',
    'out.textContent=await res.text();',
    '});',
  ].join('');

  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="robots" content="noindex, nofollow" />',
    `<title>${escapeHtml(t.deleteTitle)}</title>`,
    `<style>${BASE_STYLES}</style>`,
    '</head>',
    '<body>',
    '<main role="main">',
    `<h1>${escapeHtml(t.deleteHeading)}</h1>`,
    `<p class="bio">${escapeHtml(t.deleteIntro)}</p>`,
    '<section class="panel">',
    `<h2>${escapeHtml(t.deleteTokenHeading)}</h2>`,
    '<form id="delete-form">',
    '<div class="field">',
    `<label for="jwt-input">${escapeHtml(t.deleteJwtLabel)}</label>`,
    '<input id="jwt-input" type="password" autocomplete="off" required />',
    '</div>',
    '<div class="field">',
    `<label for="confirm-input">${escapeHtml(t.deleteConfirmLabel)}</label>`,
    '<input id="confirm-input" type="text" autocomplete="off" placeholder="DELETE" required />',
    '</div>',
    `<button type="submit">${escapeHtml(t.deleteSubmitLabel)}</button>`,
    '</form>',
    '<pre id="delete-output"></pre>',
    '</section>',
    '<section class="panel">',
    `<h2>${escapeHtml(t.deleteStatusHeading)}</h2>`,
    '<form id="status-form">',
    '<div class="field">',
    `<label for="token-input">${escapeHtml(t.deleteStatusTokenLabel)}</label>`,
    '<input id="token-input" type="text" autocomplete="off" required />',
    '</div>',
    `<button type="submit">${escapeHtml(t.deleteStatusButtonLabel)}</button>`,
    '</form>',
    '<pre id="status-output"></pre>',
    '</section>',
    '</main>',
    `<script>${scriptBody}</script>`,
    '</body>',
    '</html>',
  ].join('');
}
