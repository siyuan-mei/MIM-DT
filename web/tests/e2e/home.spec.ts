// V4 research page: result-first, static and useful without WebGL; no GLB or FEM binary before 3D is requested.
import { test, expect, Page } from '@playwright/test';
const SHOTS = process.env.SHOT_DIR;
const shot = async (p: Page, name: string, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }); };
const ready = (page: Page) => page.waitForFunction(() => (window as any).__mimdt?.ready === true, null, { timeout: 60_000 });
const missing = (page: Page) => page.evaluate(() => [...((window as any).__mimdtMissingI18n ?? [])]);
function watch(page: Page) {
  const errors: string[] = []; const failed: string[] = []; const urls: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => urls.push(r.url()));
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) failed.push(`${r.failure()?.errorText} ${r.url()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  return { errors, failed, urls };
}
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

test('home: title, resources, Figure 1 first, fixed section order, clean landing requests', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./'); await ready(page);
  await expect(page.locator('.tb-title')).toHaveText('MIM-DT: Multimodal Individualized Muscle Digital Twin');
  await expect(page.locator('.tb-res a')).toHaveText(['Research Proposal / Technical Report', 'Interactive Demo', 'Technical Documentation / Exp Logs', 'Code']);
  await expect(page.locator('.pagenav a.pn')).toHaveText(['Report', 'Interactive Demo', 'Exp Logs', 'Code']);
  // Figure 1 is the first thing after the title block and the matched comparison is on the first screen
  const order = await page.evaluate(() => [...document.querySelectorAll('main > section, main > figure, main section.sec')].map((e) => e.id).filter(Boolean));
  expect(order.filter((x) => ['s0', 'q1', 'q2', 'q3', 'q4', 'pm'].includes(x))).toEqual(['s0', 'q1', 'q2', 'q3', 'q4', 'pm']);
  for (const sel of ['.f1-a img', '.f1-p img', '.f1-d img']) {
    const b = await page.locator(sel).boundingBox(); expect(b!.y + b!.height * 0.5).toBeLessThan(900);
    expect(await page.locator(sel).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  }
  // matched panels share size (same camera and scale) and the numbers come from figure1.json
  const [ba, bp] = [await page.locator('.f1-a img').boundingBox(), await page.locator('.f1-p img').boundingBox()];
  expect(Math.abs(ba!.width - bp!.width)).toBeLessThan(1); expect(Math.abs(ba!.y - bp!.y)).toBeLessThan(1);
  const f1 = await page.evaluate(() => (window as any).__mimdt.f1);
  expect(f1.frame).toBe(42); expect(f1.rigid_aligned_rms_mm).toBeCloseTo(16.487, 3);
  await expect(page.locator('#f1-cap-body')).toContainText('16.5 mm'); await expect(page.locator('#f1-cap-body')).toContainText('26.6°');
  await expect(page.locator('#f1-sec-svg svg path.sec-on')).not.toHaveCount(0); await expect(page.locator('#f1-tr-svg svg line.tr-m')).toHaveCount(1);
  await expect(page.locator('.f1-gate')).toContainText('intervention');
  await shot(page, 'v4_en_home_first');
  // contributions (not an abstract as well), method figure
  await expect(page.locator('#co-list li')).toHaveCount(3); await expect(page.locator('#s0 .ab')).toHaveCount(0);
  await expect(page.locator('#fig2 .mfig-wide svg')).toBeVisible(); await expect(page.locator('#fig2 .mfig-wide .m-prop')).toHaveCount(0);   // proposed only in the report
  // sections: scroll through; lazy data arrive; tables are filled
  for (const id of ['q1', 'q2', 'q3', 'q4', 'pm']) { await page.locator('#' + id).scrollIntoViewIfNeeded(); }
  await expect(page.locator('#q1-t tbody tr')).toHaveCount(6); await expect(page.locator('#q2-sig svg')).toBeVisible();
  await expect(page.locator('#ev-t tbody tr')).toHaveCount(6); await expect(page.locator('#q4-t tbody tr')).toHaveCount(7);
  await expect(page.locator('#q4-plot svg polyline')).toHaveCount(1); await expect(page.locator('#pm-root .gantt svg')).toBeVisible();
  // clean landing: zero anatomy GLBs and zero FEM binaries before 3D is requested
  expect(w.urls.filter((u) => /\.glb(\?|$)/.test(u))).toEqual([]);
  expect(w.urls.filter((u) => /_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(u))).toEqual([]);
  await shot(page, 'v4_en_home_full', true);
  expect(await missing(page)).toEqual([]);
  expect(w.failed).toEqual([]); expect(w.errors).toEqual([]);
});

test('home: paired video, Q1 pick, Q2 scrub, language switch keeps state, then 3D hand-over', async ({ page }) => {
  const w = watch(page);
  await page.goto('./'); await ready(page);
  // video: replaces the two matched panels, toggles back
  await page.locator('#f1-play').click();
  await expect(page.locator('.f1-vid')).toBeVisible(); await expect(page.locator('#fig1')).toHaveClass(/f1-playing/);
  await page.locator('#f1-play').click(); await expect(page.locator('.f1-vid')).toBeHidden();
  // Q1: pick a structure on the expert overlay (centre of the slice)
  await page.locator('#q1').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!document.querySelector('#q1-t tbody tr'));
  await page.locator('#mri-mode button[data-m="pred"]').click(); await expect(page.locator('#mri-mode button[data-m="pred"]')).toHaveAttribute('aria-pressed', 'true');
  const box = await page.locator('#mri-pick').boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.42, box!.y + box!.height * 0.48);
  await expect(page.locator('#mri-info')).not.toHaveText(/Click a structure/);
  // Q2: scrub, then switch language: time cursor, overlay mode and text language
  await page.locator('#q2').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!(window as any).__mimdt.q2);
  await page.locator('#q2-t').fill('500'); const q2 = await page.evaluate(() => (window as any).__mimdt.q2); expect(q2.i).toBe(500);
  // read the Q2 plot: put its block at the top of the viewport (below the header); it must stay there across the switch
  await page.evaluate(() => { document.querySelector('#q2 .q-grid')!.scrollIntoView(); window.scrollBy(0, -((document.querySelector('.topbar') as HTMLElement).offsetHeight + 10)); });
  const top = () => page.locator('#q2 .q-grid').evaluate((e) => e.getBoundingClientRect().top); const y0 = await top();
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#q2-h')).toContainText('多模态'); await expect(page.locator('#f1-cap-body')).toContainText('股外侧肌');
  expect((await page.evaluate(() => (window as any).__mimdt.q2)).i).toBe(500);
  await expect(page.locator('#mri-mode button[data-m="pred"]')).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs((await top()) - y0)).toBeLessThan(40);                // the block being read stays in place
  expect(await missing(page)).toEqual([]);
  await shot(page, 'v4_zh_home_q2');
  await page.locator('#lang-switch button[data-lang="en"]').click();
  // hand-over to the viewer keeps clip and frame
  await page.evaluate(() => window.scrollTo(0, 0)); await page.locator('#f1-3d').click();
  await page.waitForURL(/demo\/\?clip=uci_cycle_active&frame=42/);
  await page.waitForFunction(() => (window as any).__mimdt?.heroReady === true || (window as any).__mimdt?.fallback, null, { timeout: 90_000 });
  const s = await page.evaluate(() => (window as any).__mimdt.hero?.snapshot()); if (s) { expect(s.frame).toBe(42); expect(s.clip).toBe('uci_cycle_active'); }
  expect(w.failed).toEqual([]);
});

test('home: 390 px without WebGL, reduced motion, legacy routes', async ({ browser, page }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; (HTMLCanvasElement.prototype as any).getContext = function (t: string, ...a: any[]) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  const p = await ctx.newPage(); const w = watch(p);
  const base = (test.info().project.use as any).baseURL as string; await p.goto(base); await ready(p);
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); expect(ov).toBeLessThanOrEqual(0);
  // matched crops first, side by side, with readable labels
  const [a, b] = [await p.locator('.f1-a img').boundingBox(), await p.locator('.f1-p img').boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(1); expect(a!.width).toBeGreaterThan(150);
  // robust to font metrics: a header that wraps to more lines in one panel must not shift its image against the other
  const t0 = await p.locator('.f1-p .f1-t').textContent();
  await p.locator('.f1-p .f1-t').evaluate((e) => { e.textContent = 'Activation off · a = 0 · forced long label that wraps onto several lines'; });
  const [a2, b2] = [await p.locator('.f1-a img').boundingBox(), await p.locator('.f1-p img').boundingBox()];
  expect(Math.abs(a2!.y - b2!.y)).toBeLessThan(1);
  await p.locator('.f1-p .f1-t').evaluate((e, s) => { e.textContent = s; }, t0);
  expect(await p.locator('.f1-a .f1-t').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(11);
  await expect(p.locator('#fig2 .mfig-narrow svg')).toBeVisible(); await expect(p.locator('#fig2 .mfig-wide svg')).toBeHidden();
  // reduced motion: the paired video does not autoplay on page load
  expect(await p.locator('#f1-video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await shot(p, 'v4_home_390_nowebgl');
  expect(w.failed).toEqual([]); expect(w.errors).toEqual([]); await ctx.close();
  // legacy anchors of the V2/V3 pages land on the V4 sections or the viewer
  await page.goto('./#validation'); await expect(page).toHaveURL(/#q4$/);
  await page.goto('./#s1'); await expect(page).toHaveURL(/#q1$/);
  await page.goto('./#s5'); await expect(page).toHaveURL(/#pm$/);
  await page.goto('./#lab'); await expect(page).toHaveURL(/demo\/#x-lab$/); await expect(page.locator('#x-lab')).toHaveAttribute('open', '');
  await page.goto('./report.html#validation'); await page.waitForURL(/logs\/(#validation)?$/);
  await page.goto('./docs/'); await page.waitForURL(/logs\/$/);
});
