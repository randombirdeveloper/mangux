export type PublicTierLocale = 'tr' | 'en';

export type TierColorKey =
  | 'crimson'
  | 'coral'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'indigo'
  | 'violet'
  | 'slate';

export interface PublicTierRowDto {
  readonly position: number;
  readonly label: string;
  readonly colorKey: TierColorKey;
}

export interface PublicTierListCardDto {
  readonly mediaId: string;
  readonly title: string;
  readonly kind: 'movie' | 'series' | 'anime' | 'manga' | 'manhwa' | 'manhua';
  readonly posterUrl: string | null;
  readonly tierPosition: number;
  readonly position: number;
}

export interface PublicTierTemplatePoolItemDto {
  readonly mediaId: string;
  readonly title: string;
  readonly kind: 'movie' | 'series' | 'anime' | 'manga' | 'manhwa' | 'manhua';
  readonly posterUrl: string | null;
  readonly position: number;
}

export interface SanitizedPublicTierList {
  readonly schemaVersion: 1;
  readonly shareId: string;
  readonly kind: 'list';
  readonly version: number;
  readonly title: string;
  readonly description: string;
  readonly tiers: readonly PublicTierRowDto[];
  readonly items: readonly PublicTierListCardDto[];
  readonly attributions: readonly string[];
  readonly publishedAt: string;
  readonly allCardsFiltered: boolean;
}

export interface SanitizedPublicTierTemplate {
  readonly schemaVersion: 1;
  readonly shareId: string;
  readonly kind: 'template';
  readonly version: number;
  readonly copyVersion: string;
  readonly title: string;
  readonly description: string;
  readonly tiers: readonly PublicTierRowDto[];
  readonly poolItems: readonly PublicTierTemplatePoolItemDto[];
  readonly attributions: readonly string[];
  readonly publishedAt: string;
  readonly allCardsFiltered: boolean;
}

export type SanitizedPublicTierBoard =
  | SanitizedPublicTierList
  | SanitizedPublicTierTemplate;

interface TierHtmlLabels {
  readonly listGenericTitle: string;
  readonly templateGenericTitle: string;
  readonly listBadge: string;
  readonly templateBadge: string;
  readonly openInAppLabel: string;
  readonly emptyTierLabel: string;
  readonly poolHeading: string;
  readonly emptyCardsNotice: string;
  readonly emptyTemplatePoolNotice: string;
  readonly attributionsHeading: string;
  readonly notFoundTitle: string;
  readonly notFoundHeading: string;
  readonly notFoundBody: string;
  readonly posterAltSuffix: string;
}

const LABELS: Readonly<Record<PublicTierLocale, TierHtmlLabels>> = {
  tr: {
    listGenericTitle: 'Mangux — Paylaşılan Tier Listesi',
    templateGenericTitle: 'Mangux — Paylaşılan Tier Şablonu',
    listBadge: 'Tier Listesi',
    templateBadge: 'Tier Şablonu',
    openInAppLabel: 'Mangux’ta Aç',
    emptyTierLabel: 'Bu katmanda gösterilecek eser yok.',
    poolHeading: 'Başlangıç Havuzu',
    emptyCardsNotice: 'Bu listedeki eser kartları kaynak kuralları nedeniyle şu an gösterilemiyor.',
    emptyTemplatePoolNotice: 'Bu şablon yalnızca katman düzeni içeriyor veya kartlar şu an gösterilemiyor.',
    attributionsHeading: 'Kaynak Atıfları',
    notFoundTitle: 'İçerik bulunamadı — Mangux',
    notFoundHeading: 'Bu paylaşım görüntülenemiyor',
    notFoundBody: 'Aradığınız tier listesi veya şablon gizli, kaldırılmış ya da mevcut değil.',
    posterAltSuffix: 'afişi',
  },
  en: {
    listGenericTitle: 'Mangux — Shared Tier List',
    templateGenericTitle: 'Mangux — Shared Tier Template',
    listBadge: 'Tier List',
    templateBadge: 'Tier Template',
    openInAppLabel: 'Open in Mangux',
    emptyTierLabel: 'No items in this tier.',
    poolHeading: 'Starter Pool',
    emptyCardsNotice: 'Cards in this list are currently unavailable due to source permissions.',
    emptyTemplatePoolNotice: 'This template contains tier definitions only or its starter cards are currently unavailable.',
    attributionsHeading: 'Source Attributions',
    notFoundTitle: 'Content unavailable — Mangux',
    notFoundHeading: 'This share is not available',
    notFoundBody: 'The requested tier list or template is private, removed, or does not exist.',
    posterAltSuffix: 'poster',
  },
};

const TIER_COLORS: Readonly<Record<TierColorKey, { readonly bg: string; readonly fg: string }>> = {
  crimson: { bg: '#BE123C', fg: '#FFFFFF' },
  coral: { bg: '#EA580C', fg: '#FFFFFF' },
  amber: { bg: '#D97706', fg: '#09090B' },
  emerald: { bg: '#059669', fg: '#FFFFFF' },
  sky: { bg: '#0284C7', fg: '#FFFFFF' },
  indigo: { bg: '#4F46E5', fg: '#FFFFFF' },
  violet: { bg: '#7C3AED', fg: '#FFFFFF' },
  slate: { bg: '#475569', fg: '#FFFFFF' },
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
  'main{max-width:860px;margin:0 auto;}',
  'header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:1px solid #27272A;padding-bottom:16px;}',
  '.badge{display:inline-block;background:#18181B;border:1px solid #3F3F46;border-radius:9999px;padding:2px 10px;font-size:0.78rem;color:#F43F5E;font-weight:600;margin-bottom:6px;}',
  'h1{margin:0;font-size:1.5rem;}',
  '.desc{margin:8px 0 0 0;color:#D4D4D8;}',
  '.cta{display:inline-block;background:#E11D48;color:#FFFFFF;text-decoration:none;border-radius:10px;padding:10px 16px;font-weight:600;font-size:0.9rem;white-space:nowrap;}',
  '.notice{margin:16px 0;padding:12px 14px;background:#18181B;border:1px solid #3F3F46;border-radius:10px;color:#E4E4E7;font-size:0.9rem;}',
  '.tiers{display:flex;flex-direction:column;gap:10px;margin-top:20px;}',
  '.tier-row{display:flex;border:1px solid #27272A;border-radius:12px;overflow:hidden;background:#141418;}',
  '.tier-label{min-width:96px;max-width:140px;padding:12px;font-weight:700;display:flex;align-items:center;justify-content:center;text-align:center;word-break:break-word;flex-shrink:0;}',
  '.tier-cards{display:flex;flex-wrap:wrap;gap:10px;padding:12px;flex:1;align-items:flex-start;}',
  '.empty-tier{color:#71717A;font-size:0.85rem;align-self:center;}',
  '.pool{margin-top:24px;}',
  '.pool h2{margin:0 0 12px 0;font-size:1.1rem;color:#F43F5E;}',
  '.pool-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;padding:0;list-style:none;margin:0;}',
  '.card{width:110px;background:#18181B;border:1px solid #27272A;border-radius:10px;overflow:hidden;}',
  '.pool-grid .card{width:auto;}',
  '.card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#27272A;}',
  '.card-title{padding:6px 8px;font-size:0.82rem;font-weight:600;word-break:break-word;}',
  'footer{margin-top:32px;padding-top:12px;border-top:1px solid #27272A;color:#A1A1AA;font-size:0.8rem;}',
].join('');

function renderCardHtml(
  title: string,
  posterUrl: string | null,
  labels: TierHtmlLabels,
): string {
  const safeTitle = escapeHtml(title);
  const poster =
    posterUrl !== null
      ? `<img src="${escapeHtml(posterUrl)}" alt="${safeTitle} ${escapeHtml(labels.posterAltSuffix)}" loading="lazy" />`
      : '';
  return `<div class="card">${poster}<div class="card-title">${safeTitle}</div></div>`;
}

export function renderPublicTierHtml(
  board: SanitizedPublicTierBoard,
  locale: PublicTierLocale,
): string {
  const t = LABELS[locale];
  const genericMetaTitle = board.kind === 'template' ? t.templateGenericTitle : t.listGenericTitle;
  const badge = board.kind === 'template' ? t.templateBadge : t.listBadge;
  const deepLink =
    board.kind === 'template'
      ? 'mangux://templates/' + encodeURIComponent(board.shareId)
      : 'mangux://t/' + encodeURIComponent(board.shareId);

  const safeTitle = escapeHtml(board.title);
  const safeDesc =
    board.description.length > 0 ? `<p class="desc">${escapeHtml(board.description)}</p>` : '';

  const sortedTiers = [...board.tiers].sort((a, b) => a.position - b.position);

  let noticeHtml = '';
  let contentHtml = '';

  if (board.kind === 'list') {
    const itemsByTier = new Map<number, PublicTierListCardDto[]>();
    for (const item of board.items) {
      const existing = itemsByTier.get(item.tierPosition);
      if (existing === undefined) {
        itemsByTier.set(item.tierPosition, [item]);
      } else {
        existing.push(item);
      }
    }

    if (board.allCardsFiltered || board.items.length === 0) {
      noticeHtml = `<p class="notice">${escapeHtml(t.emptyCardsNotice)}</p>`;
    }

    const rowsHtml = sortedTiers
      .map((tier) => {
        const palette = TIER_COLORS[tier.colorKey];
        const tierItems = (itemsByTier.get(tier.position) ?? []).sort(
          (a, b) => a.position - b.position,
        );
        const cardsHtml =
          tierItems.length > 0
            ? tierItems.map((item) => renderCardHtml(item.title, item.posterUrl, t)).join('')
            : `<span class="empty-tier">${escapeHtml(t.emptyTierLabel)}</span>`;
        return [
          '<div class="tier-row">',
          `<div class="tier-label" style="background:${palette.bg};color:${palette.fg};">${escapeHtml(tier.label)}</div>`,
          `<div class="tier-cards">${cardsHtml}</div>`,
          '</div>',
        ].join('');
      })
      .join('');

    contentHtml = `<section class="tiers" aria-label="${escapeHtml(t.listBadge)}">${rowsHtml}</section>`;
  } else {
    const rowsHtml = sortedTiers
      .map((tier) => {
        const palette = TIER_COLORS[tier.colorKey];
        return [
          '<div class="tier-row">',
          `<div class="tier-label" style="background:${palette.bg};color:${palette.fg};">${escapeHtml(tier.label)}</div>`,
          `<div class="tier-cards"><span class="empty-tier">${escapeHtml(t.templateBadge)}</span></div>`,
          '</div>',
        ].join('');
      })
      .join('');

    const sortedPool = [...board.poolItems].sort((a, b) => a.position - b.position);
    if (board.allCardsFiltered || sortedPool.length === 0) {
      noticeHtml = `<p class="notice">${escapeHtml(t.emptyTemplatePoolNotice)}</p>`;
    }

    const poolSection =
      sortedPool.length > 0
        ? [
            '<section class="pool" aria-labelledby="pool-heading">',
            `<h2 id="pool-heading">${escapeHtml(t.poolHeading)}</h2>`,
            '<ul class="pool-grid">',
            ...sortedPool.map(
              (item) => `<li>${renderCardHtml(item.title, item.posterUrl, t)}</li>`,
            ),
            '</ul>',
            '</section>',
          ].join('')
        : '';

    contentHtml = `<section class="tiers" aria-label="${escapeHtml(t.templateBadge)}">${rowsHtml}</section>${poolSection}`;
  }

  const attributionsFooter =
    board.attributions.length > 0
      ? `<footer><p><strong>${escapeHtml(t.attributionsHeading)}:</strong> ${board.attributions.map(escapeHtml).join(' · ')}</p></footer>`
      : '';

  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="robots" content="noindex, nofollow" />',
    `<meta property="og:title" content="${escapeHtml(genericMetaTitle)}" />`,
    '<meta property="og:type" content="website" />',
    `<title>${escapeHtml(genericMetaTitle)}</title>`,
    `<style>${BASE_STYLES}</style>`,
    '</head>',
    '<body>',
    '<main role="main">',
    '<header>',
    '<div>',
    `<span class="badge">${escapeHtml(badge)}</span>`,
    `<h1>${safeTitle}</h1>`,
    safeDesc,
    '</div>',
    `<a class="cta" href="${escapeHtml(deepLink)}">${escapeHtml(t.openInAppLabel)}</a>`,
    '</header>',
    noticeHtml,
    contentHtml,
    attributionsFooter,
    '</main>',
    '</body>',
    '</html>',
  ].join('');
}

export function renderAnonymousTierNotFoundHtml(locale: PublicTierLocale): string {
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
    `<p class="desc">${escapeHtml(t.notFoundBody)}</p>`,
    '</main>',
    '</body>',
    '</html>',
  ].join('');
}
