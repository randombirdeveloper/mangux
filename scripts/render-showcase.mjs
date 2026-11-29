import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawDir = path.join(root, 'screenshots/current');
const outputDir = path.join(root, 'docs/screenshots/current');
const { captures } = JSON.parse(readFileSync(path.join(rawDir, 'manifest.json'), 'utf8'));
mkdirSync(outputDir, { recursive: true });
const dataUrl = (filename, type) => `data:${type};base64,${readFileSync(filename).toString('base64')}`;
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined });

try {
  const page = await browser.newPage({ viewport: { width: 440, height: 950 }, deviceScaleFactor: 2 });
  async function saveWebp(filename, transparent) {
    const png = await page.screenshot({ omitBackground: transparent, animations: 'disabled' });
    const encoded = await page.evaluate(async (base64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${base64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return canvas.toDataURL('image/webp', 0.88).split(',')[1];
    }, png.toString('base64'));
    writeFileSync(path.join(outputDir, filename), Buffer.from(encoded, 'base64'));
  }

  for (const { name, label } of captures) {
    await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;width:440px;height:950px;display:grid;place-items:center;font-family:Arial,sans-serif}
      .phone{width:422px;background:#101116;border:2px solid #626572;border-radius:48px;padding:10px;position:relative;box-shadow:inset 0 0 0 3px #22252e}
      .screen{border-radius:36px;overflow:hidden;background:#0b0b0f;width:398px;color:#f5f5fa}
      .status{height:36px;display:flex;align-items:center;justify-content:space-between;padding:0 25px;font-size:13px;font-weight:600;position:relative}
      .camera{position:absolute;width:82px;height:20px;background:#050507;border-radius:12px;left:50%;top:6px;transform:translateX(-50%)}
      .signals{display:flex;align-items:center;gap:5px}.battery{width:22px;height:10px;border:1px solid #f5f5fa;border-radius:3px;padding:1px}.battery:before{content:'';display:block;background:#f5f5fa;width:16px;height:6px;border-radius:1px}
      .app{display:block;width:398px;height:861.3px;object-fit:fill}.bottom{height:22px;display:grid;place-items:center}.bottom:before{content:'';width:110px;height:4px;background:#f5f5fa;border-radius:9px}
    </style><div class="phone" aria-label="${label}"><div class="screen"><div class="status"><span>9:41</span><span class="camera"></span><div class="signals"><span>▮▮▮</span><div class="battery"></div></div></div><img class="app" src="${dataUrl(path.join(rawDir, `${name}.png`), 'image/png')}" alt="${label}"><div class="bottom"></div></div></div></html>`);
    await page.locator('img').evaluate((img) => img.decode());
    await saveWebp(`${name}.webp`, true);
    console.log(`Rendered ${name}.webp`);
  }

  await page.setViewportSize({ width: 1800, height: 1160 });
  const images = ['02-discover', '01-home', '09-tier-editor'].map((name) => dataUrl(path.join(outputDir, `${name}.webp`), 'image/webp'));
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;width:1800px;height:1160px;overflow:hidden;background:radial-gradient(ellipse at 50% 72%,#35121e 0%,#111017 47%,#08090e 78%);color:#faf8fc;font-family:Arial,sans-serif}
    header{padding-top:54px;display:flex;justify-content:center;align-items:center;gap:14px;font-size:34px;font-weight:700;letter-spacing:-1px}header img{width:48px;height:48px;border-radius:13px}
    h1{text-align:center;font-size:69px;letter-spacing:-3px;margin:26px 0 15px}p{text-align:center;color:#b9b4c2;font-size:25px;margin:0}
    .devices{position:absolute;left:0;right:0;top:285px;height:820px;display:flex;align-items:center;justify-content:center;gap:18px}.devices img{width:347px;filter:drop-shadow(0 28px 24px #0008)}.devices img:first-child{transform:rotate(-6deg) translateY(24px)}.devices img:nth-child(2){width:380px;z-index:2}.devices img:last-child{transform:rotate(6deg) translateY(24px)}
    footer{position:absolute;bottom:25px;left:0;right:0;text-align:center;color:#aaa2b3;font-size:19px;letter-spacing:2px}
  </style><header><img src="${dataUrl(path.join(root, 'assets/icon.png'), 'image/png')}" alt="">Mangux</header><h1>Bütün hikâyelerin. Tek yerde.</h1><p>Keşfet · Takip et · Kendi sıralamanı oluştur</p><div class="devices">${images.map((src) => `<img src="${src}" alt="Mangux uygulama ekranı">`).join('')}</div><footer>FİLM · DİZİ · ANİME · MANGA · MANHWA · MANHUA</footer></html>`);
  await page.locator('img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
  await saveWebp('hero-showcase.webp', false);
} finally {
  await browser.close();
}
