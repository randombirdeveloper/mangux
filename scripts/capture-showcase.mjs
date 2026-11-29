import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.argv[2] ?? 'http://localhost:8081';
const rawDir = path.join(root, 'screenshots/current');
const outputDir = path.join(root, 'docs/screenshots/current');
mkdirSync(rawDir, { recursive: true });
mkdirSync(outputDir, { recursive: true });
const common = JSON.parse(readFileSync(path.join(root, 'src/i18n/locales/tr/common.json'), 'utf8'));
const catalog = JSON.parse(readFileSync(path.join(root, 'src/i18n/locales/tr/catalog.json'), 'utf8'));
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined });
const captures = [];

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'tr-TR' });
  await context.addInitScript(() => {
    localStorage.setItem('mangux.language.preferences.v1', JSON.stringify({ state: { uiLanguage: 'tr', hasExplicitUiLanguage: true, contentLanguage: 'tr', discoveryRegion: 'TR' }, version: 0 }));
    localStorage.setItem('mangux.theme.preferences.v1', JSON.stringify({ state: { mode: 'dark', darkSurface: 'black', lightSurface: 'light', accent: 'red', highContrast: false, reduceMotion: 'on', largeTextScale: 'default' }, version: 0 }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);

  async function capture(name, label) {
    console.log(`Preparing ${name}`);
    await page.evaluate(async () => {
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 5000))]);
      const visibleImages = Array.from(document.images).filter((img) => {
        const rect = img.getBoundingClientRect();
        return rect.top < innerHeight && rect.bottom > 0 && rect.left < innerWidth && rect.right > 0;
      });
      await Promise.race([
        Promise.all(visibleImages.map((img) => img.decode().catch(() => undefined))),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
    });
    await page.screenshot({ path: path.join(rawDir, `${name}.png`), animations: 'disabled' });
    captures.push({ name, label, route: new URL(page.url()).pathname });
    console.log(`Captured ${name}`);
  }

  async function findAndTrack(title, category) {
    await page.getByTestId('bottom-tab-search').click();
    await page.getByRole('button', { name: category, exact: true }).click();
    await page.getByRole('textbox').fill(title);
    const label = catalog.card.openMediaA11y.replace('{{title}}', title);
    await page.getByRole('button', { name: label, exact: true }).first().waitFor();
    return page.getByRole('button', { name: label, exact: true }).first();
  }

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  console.log('Application loaded');
  await page.getByText('Öne çıkan', { exact: true }).first().waitFor();
  await capture('01-home', 'Ana Sayfa');
  await page.getByTestId('bottom-tab-discover').click();
  await page.getByRole('button', { name: /detayını aç/ }).first().waitFor();
  await capture('02-discover', 'Keşfet');
  let result = await findAndTrack('Breaking Bad', 'Dizi');
  await capture('03-search', 'Ara');
  await result.click();
  await page.getByTestId('media-detail-add-to-list').click();
  await page.getByTestId('media-detail-edit-tracking').waitFor();
  const increment = page.getByRole('button', { name: '+1', exact: true });
  if (await increment.count() > 0) await increment.click();
  await page.getByTestId('media-detail-favorite-button').click();
  await capture('04-detail', 'Eser detayı');
  await page.getByRole('button', { name: common.a11y.backButton, exact: true }).click();
  result = await findAndTrack('Başlangıç', 'Film');
  await result.click();
  await page.getByTestId('media-detail-add-to-list').click();
  await page.getByTestId('media-detail-edit-tracking').waitFor();
  await page.getByRole('button', { name: common.a11y.backButton, exact: true }).click();
  await page.getByTestId('bottom-tab-library').click();
  await page.locator('[data-testid^="library-card-"][data-testid$="-quick-action"]').first().click();
  await page.getByTestId('library-progress-toast').waitFor();
  await page.waitForTimeout(4700);
  await capture('05-library', 'Listeler');
  await page.getByTestId('bottom-tab-profile').click();
  await capture('06-profile', 'Profil');
  await page.getByTestId('profile-open-stats').getByRole('button').click();
  await capture('08-statistics', 'İstatistikler');
  await page.getByRole('button', { name: common.a11y.backButton, exact: true }).click();
  await page.getByTestId('profile-open-settings').click();
  await capture('07-settings', 'Ayarlar');
  await page.getByRole('button', { name: common.a11y.backButton, exact: true }).click();
  await page.getByTestId('bottom-tab-library').click();
  await page.getByTestId('library-tier-lists-button').click();
  await page.getByTestId('tier-hub-create-button').click();
  await page.getByTestId('new-board-title-input').fill('Film ve dizi favorilerim');
  await page.getByTestId('new-board-submit-button').click();
  await page.getByTestId('tier-editor-add-media-button').click();
  await page.getByRole('tab', { name: 'Kütüphanem', exact: true }).click();
  const picker = page.getByTestId('media-picker-sheet');
  await picker.getByRole('checkbox').first().waitFor();
  const count = await picker.getByRole('checkbox').count();
  for (let i = 0; i < Math.min(count, 2); i += 1) await picker.getByRole('checkbox').nth(i).click();
  await page.getByTestId('picker-confirm-add-button').click();
  await picker.waitFor({ state: 'hidden' });
  for (let i = 0; i < Math.min(count, 2); i += 1) {
    await page.getByTestId('tier-unranked-pool').locator('[data-testid^="tier-card-"]').first().click();
    await page.getByTestId('card-menu-move-to-tier-toggle').click();
    await page.locator('[data-testid^="card-menu-move-tier-"]').nth(i).click();
    await page.getByTestId('tier-card-menu-sheet').waitFor({ state: 'hidden' });
  }
  await capture('09-tier-editor', 'Tier listesi');
  writeFileSync(path.join(rawDir, 'manifest.json'), JSON.stringify({ baseUrl, viewport: { width: 390, height: 844 }, captures }, null, 2));
} finally {
  await browser.close();
}
