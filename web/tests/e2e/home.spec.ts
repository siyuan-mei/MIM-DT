// V5 research page: method first (static markup, hydrated), paired activation-on/off second, Q1–Q4 topic frames, glossary.
// Useful without WebGL; no GLB or FEM binary before 3D is requested. Measured typography/containment of the method graph.
import { test, expect, Page } from '@playwright/test';
import { methodGeometry } from './helpers';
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

test('home: method first in the initial HTML, paired figure second, fixed section order, clean landing requests', async ({ page }) => {
  const w = watch(page);
  const raw = await (await page.request.get('./')).text();                                     // cold visitors see the method without JS
  expect(raw).toContain('data-mf="mri"'); expect(raw).toContain('data-mf="fem"'); expect(raw).not.toContain('<!--MFIG:start-->');
  expect(raw.indexOf('id="method"')).toBeLessThan(raw.indexOf('id="paired"'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./'); await ready(page);
  await expect(page.locator('.tb-title')).toHaveText('MIM-DT: Multimodal Individualized Muscle Digital Twin');
  await expect(page.locator('.tb-res a').first()).toHaveAttribute('href', 'proposal/');
  const order = await page.evaluate(() => [...document.querySelectorAll('main > figure, main > section')].map((e) => e.id).filter(Boolean));
  expect(order).toEqual(['method', 'paired', 'q1', 'q2', 'q3', 'q4', 'pm', 'glossary']);
  // Figure 1: on the first screen, legible, contained, routed
  const m = await methodGeometry(page);
  expect(m.minLabel).toBeGreaterThanOrEqual(14); expect(m.minTitle).toBeGreaterThanOrEqual(16);
  expect(m.over).toEqual([]); expect(m.overlaps).toEqual([]); expect(m.cross).toEqual([]); expect(m.routed).toBe(11);
  expect((await page.locator('#method').boundingBox())!.y).toBeLessThan(400);
  await expect(page.locator('#method [data-mf-cap-h]')).toHaveText('Figure 1. How the muscle twin is built and driven.');
  await expect(page.locator('#method .mf-g')).toHaveCount(4);
  await shot(page, 'v5_en_home_first');
  // Figure 2: matched panels share size, numbers from figure1.json, result next to the question
  await page.locator('#paired').scrollIntoViewIfNeeded();
  await expect(page.locator('#paired-h')).toHaveText('What changes when activation is switched on?');
  await expect(page.locator('#paired .p2-res')).toContainText('16.5 mm');
  await expect(page.locator('#f1-video')).toHaveAttribute('poster', /paired_poster\.webp$/);       // motion mode by default (poster → movie)
  await page.locator('#f1-peak').click();                                                          // exact static comparison
  await expect(page.locator('.f1-a img')).toBeVisible();
  const [ba, bp] = [await page.locator('.f1-a img').boundingBox(), await page.locator('.f1-p img').boundingBox()];
  expect(Math.abs(ba!.width - bp!.width)).toBeLessThan(1); expect(Math.abs(ba!.y - bp!.y)).toBeLessThan(1);
  const f1 = await page.evaluate(() => (window as any).__mimdt.f1);
  expect(f1.frame).toBe(42); expect(f1.rigid_aligned_rms_mm).toBeCloseTo(16.487, 3);
  await expect(page.locator('#f1-cap-h')).toHaveText('Figure 2. Same knee trajectory, activation on vs off.');
  await expect(page.locator('#f1-cap-body')).toContainText('16.5 mm'); await expect(page.locator('.f1-gate')).toContainText('intervention');
  await expect(page.locator('#f1-sec-svg svg path.sec-on')).not.toHaveCount(0); await expect(page.locator('#f1-tr-svg svg line.tr-m')).toHaveCount(1);
  // Q sections: topic frames, leads with one strong phrase, lazy data, tables filled; parameter tables behind disclosures
  for (const id of ['q1', 'q2', 'q3', 'q4', 'pm', 'glossary']) await page.locator('#' + id).scrollIntoViewIfNeeded();
  for (const q of [1, 2, 3, 4]) { await expect(page.locator(`#q${q}.qsec.qs-${q} .qn`)).toHaveText(`Q${q}`); await expect(page.locator(`#q${q} .q-lead strong`)).toHaveCount(1); }
  await expect(page.locator('#q1-t tbody tr')).toHaveCount(6); await expect(page.locator('#q2-sig svg')).toBeVisible();
  await expect(page.locator('#ev-t tbody tr')).toHaveCount(6); await expect(page.locator('#q4-t tbody tr')).toHaveCount(8);
  await expect(page.locator('#q4-t')).toContainText('E30');
  await expect(page.locator('#q3-cfg')).toBeHidden(); await expect(page.locator('#gl-list dt')).toHaveCount(10);
  await expect(page.locator('#q1-find')).toContainText('Dice');
  expect(w.urls.filter((u) => /\.glb(\?|$)/.test(u))).toEqual([]);
  expect(w.urls.filter((u) => /_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(u))).toEqual([]);
  await shot(page, 'v5_en_home_full', true);
  expect(await missing(page)).toEqual([]);
  expect(w.failed).toEqual([]); expect(w.errors).toEqual([]);
});

test('home: MRI pick is semantic (label rasters), per overlay, localized, and robust to rapid changes', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./'); await ready(page);
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await page.locator('#q1').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!document.querySelector('#q1-t tbody tr'));
  const click = async (x: number, y: number) => {
    const b = (await page.locator('#mri-img').boundingBox())!; const k = Math.min(b.width / 176, b.height / 182);
    await page.mouse.click(b.x + (b.width - 176 * k) / 2 + (x + 0.5) * k, b.y + (b.height - 182 * k) / 2 + (y + 0.5) * k);
    await page.waitForFunction(([x, y]) => (window as any).__mimdt.mriPick?.x === x && (window as any).__mimdt.mriPick?.y === y, [x, y]);
  };
  const mode = (m: string) => page.locator(`#mri-mode button[data-m="${m}"]`).click();
  const info = page.locator('#mri-info'); const pick = () => page.evaluate(() => (window as any).__mimdt.mriPick);
  // the audited pixel: expert = sartorius, automatic = background
  await mode('pred'); await click(116, 104);
  expect(await pick()).toMatchObject({ slice: 8, x: 116, y: 104, ref: 'sartorius', pred: 'background' });
  await expect(info).toContainText('自动分割'); await expect(info).toContainText('背景'); await expect(info).not.toContainText('缝匠肌'); await expect(info).not.toContainText('Sartorius');
  await mode('ref'); await expect(info).toContainText('缝匠肌'); await expect(info).toContainText('0.85'); await expect(info).toContainText('整个结构');
  await mode('err'); await expect(info).toContainText('仅专家标注'); await expect(info).toContainText('缝匠肌');
  // language round trip regenerates the sentence from identity
  await page.locator('#lang-switch button[data-lang="en"]').click(); await expect(info).toContainText('Expert only'); await expect(info).toContainText('Sartorius'); await expect(info).not.toContainText('缝匠肌');
  await page.locator('#lang-switch button[data-lang="zh"]').click(); await expect(info).toContainText('仅专家标注'); await expect(info).toContainText('缝匠肌');
  // shared display colours resolve to ONE structure (femur shares its RGB with patella/tibia/fibula; semimembranosus with gluteus maximus)
  await mode('ref'); await click(50, 91); expect((await pick()).ref).toBe('femur'); await expect(info).toContainText('股骨'); await expect(info).not.toContainText('髌骨');
  await click(98, 127); expect((await pick()).ref).toBe('semimembranosus'); await expect(info).not.toContainText('臀大肌');
  // background pixel
  await click(2, 2); expect(await pick()).toMatchObject({ ref: 'background' }); await expect(info).toContainText('背景');
  await shot(page, 'v5_zh_mri_pick');
  // rapid change: a click followed at once by a slice change must not leave a stale readout
  await page.evaluate(() => { const c = document.querySelector('#mri-pick')!; const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('click', { clientX: r.left + r.width * 0.66, clientY: r.top + r.height * 0.57, bubbles: true }));
    const s = document.querySelector('#mri-s') as HTMLInputElement; s.value = '3'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(500); expect(await pick()).toBeNull(); await expect(info).toContainText('点击切片');
  expect(await missing(page)).toEqual([]); expect(w.failed).toEqual([]); expect(w.errors).toEqual([]);
});

test('home: paired video, Q2 scrub, language switch keeps state, then 3D hand-over', async ({ page }) => {
  const w = watch(page);
  await page.goto('./'); await ready(page);
  await page.locator('#paired').scrollIntoViewIfNeeded();
  await expect(page.locator('.f1-vid')).toBeVisible(); await expect(page.locator('#fig-paired')).toHaveClass(/f1-motion/);
  await page.locator('#f1-play').click(); await page.waitForFunction(() => (window as any).__mimdt.pairObj.state !== 'poster' || (window as any).__mimdt.pairObj.userPaused);
  await page.locator('#q2').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!(window as any).__mimdt.q2);
  await page.locator('#q2-t').fill('500'); expect((await page.evaluate(() => (window as any).__mimdt.q2)).i).toBe(500);
  await page.evaluate(() => { document.querySelector('#q2 .q-grid')!.scrollIntoView(); window.scrollBy(0, -((document.querySelector('.topbar') as HTMLElement).offsetHeight + 10)); });
  const top = () => page.locator('#q2 .q-grid').evaluate((e) => e.getBoundingClientRect().top); const y0 = await top();
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#q2-h')).toContainText('多模态'); await expect(page.locator('#f1-cap-body')).toContainText('股外侧肌');
  await expect(page.locator('#method [data-mf-cap-h]')).toHaveText('图 1. 肌肉孪生如何构建与驱动。');
  expect((await page.evaluate(() => (window as any).__mimdt.q2)).i).toBe(500);
  expect(Math.abs((await top()) - y0)).toBeLessThan(40);
  expect(await missing(page)).toEqual([]);
  await shot(page, 'v5_zh_home_q2');
  await page.locator('#lang-switch button[data-lang="en"]').click();
  await page.locator('#paired').scrollIntoViewIfNeeded(); await page.locator('#f1-3d').click();
  await page.waitForURL(/demo\/\?clip=uci_cycle_active&frame=42/);
  await page.waitForFunction(() => (window as any).__mimdt?.heroReady === true || (window as any).__mimdt?.fallback, null, { timeout: 90_000 });
  const s = await page.evaluate(() => (window as any).__mimdt.hero?.snapshot()); if (s) { expect(s.frame).toBe(42); expect(s.clip).toBe('uci_cycle_active'); }
  expect(w.failed).toEqual([]);
});

test('home: method graph geometry at 390 / 768 / 1440 in both languages', async ({ page }) => {
  for (const lang of ['en', 'zh']) for (const [wd, ht] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width: wd, height: ht });
    await page.goto('./'); await ready(page);
    await page.evaluate((l) => (window as any).__mimdt.setLang(l), lang);
    const m = await methodGeometry(page);
    expect(m.minLabel, `${lang} ${wd}`).toBeGreaterThanOrEqual(14); expect(m.minTitle, `${lang} ${wd}`).toBeGreaterThanOrEqual(16);
    expect(m.over, `${lang} ${wd}`).toEqual([]); expect(m.overlaps, `${lang} ${wd}`).toEqual([]); expect(m.cross, `${lang} ${wd}`).toEqual([]);
    expect(m.routed).toBe(11); expect(m.overflowX).toBeLessThanOrEqual(0);
    if (SHOTS) await page.locator('#method').screenshot({ path: `${SHOTS}/v5_${lang}_method_${wd}.png` });
  }
});

test('home: 390 px without WebGL, reduced motion, legacy routes', async ({ browser, page }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; (HTMLCanvasElement.prototype as any).getContext = function (t: string, ...a: any[]) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  const p = await ctx.newPage(); const w = watch(p);
  const base = (test.info().project.use as any).baseURL as string; await p.goto(base); await ready(p);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await p.locator('#paired').scrollIntoViewIfNeeded();
  expect(await p.locator('#f1-video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);    // reduced motion: poster, no autoplay
  await p.locator('#f1-peak').click();
  const [a, b] = [await p.locator('.f1-a img').boundingBox(), await p.locator('.f1-p img').boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(1); expect(a!.width).toBeGreaterThan(150);
  const t0 = await p.locator('.f1-p .f1-t').textContent();
  await p.locator('.f1-p .f1-t').evaluate((e) => { e.textContent = 'Activation off · a = 0 · forced long label that wraps onto several lines'; });
  const [a2, b2] = [await p.locator('.f1-a img').boundingBox(), await p.locator('.f1-p img').boundingBox()];
  expect(Math.abs(a2!.y - b2!.y)).toBeLessThan(1);
  await p.locator('.f1-p .f1-t').evaluate((e, s) => { e.textContent = s; }, t0);
  expect(await p.locator('.f1-a .f1-t').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(13);
  await shot(p, 'v5_home_390_nowebgl');
  expect(w.failed).toEqual([]); expect(w.errors).toEqual([]); await ctx.close();
  // legacy anchors: V4 #fig1 (paired) and #fig2 (method) keep reaching the same content; V2/V3 anchors land on V5 sections or the viewer
  await page.goto('./#fig1'); await expect(page).toHaveURL(/#paired$/);
  await page.goto('./#fig2'); await expect(page).toHaveURL(/#method$/);
  await page.goto('./#validation'); await expect(page).toHaveURL(/#q4$/);
  await page.goto('./#s1'); await expect(page).toHaveURL(/#q1$/);
  await page.goto('./#s5'); await expect(page).toHaveURL(/#pm$/);
  await page.goto('./#lab'); await expect(page).toHaveURL(/demo\/#x-lab$/); await expect(page.locator('#x-lab')).toHaveAttribute('open', '');
  await page.goto('./report.html#validation'); await page.waitForURL(/logs\/(#validation)?$/);
  await page.goto('./docs/'); await page.waitForURL(/logs\/$/);
});
