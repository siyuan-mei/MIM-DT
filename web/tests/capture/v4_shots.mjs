// V4 visual QA: full-page and first-screen screenshots of the research page, demo and report (EN/ZH, laptop/small/phone, no-WebGL).
import { chromium } from '@playwright/test';
const BASE = process.env.BASE_URL, OUT = process.env.SHOT_DIR;
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args: GL });
const shots = [
  ['home_1440_en', '', 1440, 900, 'en', false], ['home_1440_zh', '', 1440, 900, 'zh', false], ['home_1280_en', '', 1280, 760, 'en', false],
  ['home_390_en', '', 390, 844, 'en', false], ['home_390_zh_nowebgl', '', 390, 844, 'zh', true],
  ['demo_1440_en', 'demo/?clip=uci_cycle_active&frame=42', 1440, 900, 'en', false], ['demo_390_en', 'demo/?clip=uci_cycle_active&frame=42', 390, 844, 'en', false],
  ['report_1440_en', 'proposal/', 1440, 900, 'en', false], ['report_1440_zh_arch', 'proposal/#arch', 1440, 900, 'zh', false], ['report_390_en_arch', 'proposal/#arch', 390, 844, 'en', false],
];
for (const [name, path, w, h, lang, nogl] of shots) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  if (nogl) await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  await ctx.addInitScript((l) => { try { localStorage.setItem('mimdt.lang', l); } catch {} }, lang);
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.evaluate((l) => window.__mimdt?.setLang?.(l), lang);
  if (path.startsWith('demo')) await page.waitForFunction(() => window.__mimdt?.heroReady === true || window.__mimdt?.fallback, null, { timeout: 120000 }).catch(() => {});
  if (!path) { for (const id of ['q1', 'q2', 'q4', 'pm']) { await page.locator('#' + id).scrollIntoViewIfNeeded(); await page.waitForTimeout(400); } await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300); }
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${name}_first.png` });
  await page.screenshot({ path: `${OUT}/${name}_full.png`, fullPage: true });
  console.log(name, 'errors:', errs.length ? errs.join(' | ') : 'none');
  await ctx.close();
}
await browser.close();
