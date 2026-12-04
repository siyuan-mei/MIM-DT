// Final homepage (HSMR-style): title + resources → Figure 1 (4 synchronized animations) → Figure 2 (snapshots + signals) →
// Figure 3 (compact method) → More Results (Q1–Q4) → Project Management. Useful without WebGL; no GLB/FEM before the viewer.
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
const rect = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height]; });
const maxDiff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

test('home: HSMR order, static figures in the initial HTML, resources, no limitation section, clean landing', async ({ page }) => {
  const w = watch(page);
  const raw = await (await page.request.get('./')).text();
  for (const k of ['data-panel="mri_input"', 'data-panel="auto_segmentation"', 'data-panel="full_anatomy"', 'data-panel="muscle_closeup"', 'automatic-segmentation', 'class="f2-snap"', 'data-mf="fem"']) expect(raw, k).toContain(k);
  expect(raw).not.toMatch(/<source src="[^"]*media\/figure1/);                                 // inert until near view
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('./'); await ready(page);
  await expect(page.locator('.hp-h1')).toHaveText('MIM-DT'); await expect(page.locator('.hp-sub')).toHaveText('Multimodal Individualized Muscle Digital Twin');
  await expect(page.locator('.hp-res a')).toHaveText(['Research Proposal', 'Interactive Demo', 'Technical Documentation', 'Experiment Logs', 'Code']);
  await expect(page.locator('.hp-res a').first()).toHaveAttribute('href', 'proposal/');
  expect(await page.evaluate(() => [...document.querySelectorAll('main > section')].map((e) => e.id).filter(Boolean))).toEqual(['figure1', 'figure2', 'figure3', 'results', 'pm']);
  await expect(page.locator('.lim, .limitation, [class*="limit"]')).toHaveCount(0);
  const g = (await page.locator('#figure1 .f1g-grid').boundingBox())!; expect(g.y).toBeLessThan(360); expect(g.width).toBeGreaterThan(1000); expect(g.y + g.height / 2).toBeLessThan(900 + 120);   // top row fully on the first screen
  await expect(page.locator('#figure1 video.f1g-v')).toHaveCount(4);
  for (const v of await page.locator('#figure1 video.f1g-v').all()) { expect(await v.getAttribute('poster')).toMatch(/media\/figure1\/.*\.(webp|png|jpg)$/); }
  await shot(page, 'final_en_home_first');
  for (const id of ['figure2', 'figure3', 'results', 'pm']) await page.locator('#' + id).scrollIntoViewIfNeeded();
  await expect(page.locator('#q4-t tbody tr')).toHaveCount(8); await expect(page.locator('#pm-root .gantt svg')).toBeVisible();
  for (const [q, href] of [['q1', 'proposal/#ans-q1'], ['q2', 'proposal/#ans-q2'], ['q3', 'proposal/#ans-q3'], ['q4', 'proposal/#ans-q4']]) await expect(page.locator(`#${q} .mr-link a`)).toHaveAttribute('href', href);
  expect(w.urls.filter((u) => /\.glb(\?|$)/.test(u))).toEqual([]); expect(w.urls.filter((u) => /_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(u))).toEqual([]);
  await shot(page, 'final_en_home_full', true);
  expect(await missing(page)).toEqual([]); expect(w.failed).toEqual([]); expect(w.errors).toEqual([]);
});

test('Figure 1: four animations play when visible, pairs stay in step, pause offscreen, size never changes, one encoding each', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('./'); await ready(page);
  const r0 = await rect(page, '#figure1'); const r0n = await rect(page, '#figure2');
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLVideoElement>('#figure1 video')].every((v) => !v.paused && v.currentTime > 0.2), null, { timeout: 30_000 });
  const d = await page.evaluate(() => (window as any).__mimdt.teaser.drift()); expect(d).toBeLessThan(0.1);
  expect(maxDiff(r0, await rect(page, '#figure1'))).toBeLessThanOrEqual(2); expect(maxDiff(r0n, await rect(page, '#figure2'))).toBeLessThanOrEqual(2);
  const per = (ext: string) => [...new Set(w.urls.filter((u) => u.includes('/media/figure1/') && u.endsWith(ext)).map((u) => u.split('/').pop()))].length;
  expect(per('.mp4') + per('.webm')).toBe(4);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(600);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('#figure1 video')].every((v) => v.paused))).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForFunction(() => !document.querySelector<HTMLVideoElement>('#figure1 video')!.paused, null, { timeout: 15_000 });
  await page.locator('#f1g-play').click(); await page.evaluate(() => window.scrollTo(0, 3000)); await page.waitForTimeout(300); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(800);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('#figure1 video')].every((v) => v.paused))).toBe(true);
  const t0 = await page.evaluate(() => document.querySelector<HTMLVideoElement>('#figure1 video')!.currentTime);
  await page.locator('#lang-switch button[data-lang="zh"]').click(); await expect(page.locator('#figure1 .f1g-label').first()).toContainText('MRI 输入');
  expect(await page.evaluate(() => document.querySelector<HTMLVideoElement>('#figure1 video')!.currentTime)).toBeCloseTo(t0, 2);
  expect(await missing(page)).toEqual([]); expect(w.errors).toEqual([]);
});

test('Figure 1: reduced motion keeps posters; media failure leaves posters and no errors', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }); const p = await ctx.newPage();
  await p.goto('./'); await ready(p); await p.waitForTimeout(1500);
  expect(await p.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('#figure1 video')].every((v) => v.paused && v.currentTime === 0))).toBe(true);
  await ctx.close();
  const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const q = await c2.newPage(); const errs: string[] = []; q.on('pageerror', (e) => errs.push(String(e)));
  await q.route(/media\/figure1\/.*\.(mp4|webm)/, (r) => r.abort()); await q.goto('./'); await ready(q); await q.waitForTimeout(2000);
  for (const v of await q.locator('#figure1 video').all()) expect(await v.getAttribute('poster')).toBeTruthy();
  const b = (await q.locator('#figure1 .f1g-grid').boundingBox())!; expect(b.height).toBeGreaterThan(400);
  expect(errs).toEqual([]); await c2.close();
});

test('Figure 2: snapshots and markers come from one manifest; selection highlights without moving the layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('./'); await ready(page);
  const m = await page.evaluate(() => (window as any).__mimdt.m2); const fr = m.frames ?? m.selected_frames;
  await expect(page.locator('#figure2 .f2-snap')).toHaveCount(fr.length); await expect(page.locator('#figure2 .f2-mk')).toHaveCount(fr.length);
  for (let i = 0; i < fr.length; i++) {
    const t = fr[i].t_cycle_s;
    await expect(page.locator('#figure2 .f2-lab').nth(i)).toContainText(`${t.toFixed(2)} s`); await expect(page.locator('#figure2 .f2-lab').nth(i)).toContainText(`θ = ${fr[i].knee_deg.toFixed(1)}°`);
    await expect(page.locator('#figure2 .f2-lab').nth(i)).toContainText(`a = ${fr[i].activation.toFixed(2)}`);
  }
  await page.locator('#figure2').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
  const sels = ['#figure2', '#figure2 .f2-media', '#figure3']; const before = await Promise.all(sels.map((s) => rect(page, s)));
  await page.locator('#figure2 .f2-snap').nth(1).click(); await expect(page.locator('#figure2 .f2-mk[data-t="2"]')).toHaveClass(/sel/);
  await page.locator('#figure2 .f2-mk[data-t="3"]').click(); await expect(page.locator('#figure2 .f2-snap').nth(2)).toHaveClass(/sel/);
  const plot = (await page.locator('#figure2 .f2-svg').boundingBox())!; await page.mouse.move(plot.x + plot.width * 0.5, plot.y + plot.height * 0.4); await expect(page.locator('#f2-tip')).toBeVisible();
  const after = await Promise.all(sels.map((s) => rect(page, s)));
  for (let i = 0; i < sels.length; i++) expect(maxDiff(before[i], after[i]), sels[i]).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => (window as any).__mimdt.f2.selected)).toBe(3);
  if (SHOTS) await page.locator('#figure2').screenshot({ path: `${SHOTS}/final_en_figure2.png` });
});

test('Figure 3 and More Results: compact method that shows what runs; MRI pick semantic; Q3 movie labels', async ({ page }) => {
  for (const [wd, ht] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: wd, height: ht }); await page.goto('./'); await ready(page); await page.locator('#figure3').scrollIntoViewIfNeeded();
    if (SHOTS) await page.locator('#figure3').screenshot({ path: `${SHOTS}/final_en_figure3_${wd}.png` });
    const g = await methodGeometry(page, '#method');
    expect(g.minLabel, String(wd)).toBeGreaterThanOrEqual(14); expect(g.minTitle).toBeGreaterThanOrEqual(16); expect(g.over).toEqual([]); expect(g.overlaps).toEqual([]); expect(g.cross).toEqual([]); expect(g.routed).toBe(6);
    expect(g.overflowX).toBeLessThanOrEqual(0);
    if (SHOTS) await page.locator('#figure3').screenshot({ path: `${SHOTS}/final_en_figure3_${wd}.png` });
  }
  await expect(page.locator('#method')).toContainText('expert reference labels'); await expect(page.locator('#method')).not.toContainText('MuscleMap');
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('./'); await ready(page);
  await page.locator('#lang-switch button[data-lang="zh"]').click(); await page.locator('#q1').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!document.querySelector('#q1-t tbody tr'));
  const b = (await page.locator('#mri-img').boundingBox())!; const k = Math.min(b.width / 176, b.height / 182);
  await page.locator('#mri-mode button[data-m="pred"]').click(); await page.mouse.click(b.x + (b.width - 176 * k) / 2 + 116.5 * k, b.y + (b.height - 182 * k) / 2 + 104.5 * k);
  await page.waitForFunction(() => (window as any).__mimdt.mriPick?.x === 116);
  expect(await page.evaluate(() => (window as any).__mimdt.mriPick)).toMatchObject({ ref: 'sartorius', pred: 'background' }); await expect(page.locator('#mri-info')).toContainText('背景');
  await expect(page.locator('#q3 .f1-vlab .lg-on b')).toHaveText('肌电驱动主动有限元'); await expect(page.locator('#q3 .f1-vlab .lg-off b')).toHaveText('被动有限元（零激活）');
  await expect(page.locator('#q3 [data-k="p2.res"]')).toContainText('16.5 mm');
  expect(await missing(page)).toEqual([]);
});

test('home: 390 px without WebGL, legacy routes', async ({ browser, page }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; (HTMLCanvasElement.prototype as any).getContext = function (t: string, ...a: any[]) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  const p = await ctx.newPage(); const errs: string[] = []; p.on('pageerror', (e) => errs.push(String(e)));
  const base = (test.info().project.use as any).baseURL as string; await p.goto(base); await ready(p);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const cols = await p.evaluate(() => getComputedStyle(document.querySelector('#figure1 .f1g-grid')!).gridTemplateColumns.split(' ').length); expect(cols).toBe(2);
  expect(await p.locator('#figure1 .f1g-label').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(13);
  await shot(p, 'final_home_390_nowebgl'); expect(errs).toEqual([]); await ctx.close();
  await page.goto('./#fig1'); await expect(page).toHaveURL(/#paired$/);
  await page.goto('./#fig2'); await expect(page).toHaveURL(/#method$/);
  await page.goto('./#validation'); await expect(page).toHaveURL(/#q4$/);
  await page.goto('./#s1'); await expect(page).toHaveURL(/#q1$/);
  await page.goto('./#s5'); await expect(page).toHaveURL(/#pm$/);
  await page.goto('./#lab'); await expect(page).toHaveURL(/demo\/#x-lab$/);
  await page.goto('./report.html#validation'); await page.waitForURL(/logs\/(#validation)?$/);
  await page.goto('./docs/'); await page.waitForURL(/logs\/$/);
});

test('Figure 1: automatic segmentation panel; movement selector switches both lower panels together, in step, without layout change', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('./'); await ready(page);
  await expect(page.locator('#figure1 [data-panel="auto_segmentation"] .f1g-label')).toContainText('Automatic Segmentation (MuscleMap)');
  expect(await page.locator('#figure1 [data-panel="auto_segmentation"] video').getAttribute('poster')).toMatch(/automatic-segmentation-poster/);
  const m = await page.evaluate(() => (window as any).__mimdt.m1); const motions = m.motions;
  test.skip(!motions || motions.length < 2, 'single movement');
  await expect(page.locator('#figure1 .f1g-mv')).toHaveCount(motions.length);
  await expect(page.locator('#figure1 .f1g-mv').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#f1g-method')).toContainText('EMG-driven active FEM');
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLVideoElement>('#figure1 video')].every((v) => !v.paused), null, { timeout: 30_000 });
  const sel = ['#figure1', '#figure2']; const before = await Promise.all(sel.map((x) => rect(page, x)));
  const mri0 = await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-panel="mri_input"] video')!.currentSrc);
  const second = motions[1];
  await page.locator(`#figure1 .f1g-mv[data-motion="${second.id}"]`).click();
  await page.waitForFunction(() => (window as any).__mimdt.motion?.switching === false, null, { timeout: 30_000 });
  const st = await page.evaluate(() => { const c = document.querySelector<HTMLVideoElement>('[data-panel="full_anatomy"] video')!, d = document.querySelector<HTMLVideoElement>('[data-panel="muscle_closeup"] video')!;
    return { c: c.currentSrc, d: d.currentSrc, cp: c.poster, dp: d.poster, drift: Math.abs(c.currentTime - d.currentTime), playing: !c.paused && !d.paused }; });
  expect(st.c).toContain(`motions/${second.id}/`); expect(st.d).toContain(`motions/${second.id}/`); expect(st.cp).toContain(second.id); expect(st.dp).toContain(second.id);
  expect(st.drift).toBeLessThan(0.1); expect(st.playing).toBe(true);
  await expect(page.locator('#f1g-method')).toContainText(second.method.en);
  await expect(page.locator(`#figure1 .f1g-mv[data-motion="${second.id}"]`)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-panel="mri_input"] video')!.currentSrc)).toBe(mri0);   // upper pair unchanged
  const after = await Promise.all(sel.map((x) => rect(page, x))); for (let i = 0; i < sel.length; i++) expect(maxDiff(before[i], after[i]), sel[i]).toBeLessThanOrEqual(2);
  // rapid double switch: the later selection wins
  await page.locator(`#figure1 .f1g-mv[data-motion="${motions[0].id}"]`).click(); await page.locator(`#figure1 .f1g-mv[data-motion="${second.id}"]`).click();
  await page.waitForFunction((id) => (window as any).__mimdt.motion?.id === id && (window as any).__mimdt.motion?.switching === false, second.id, { timeout: 30_000 });
  expect(await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-panel="muscle_closeup"] video')!.currentSrc)).toContain(`motions/${second.id}/`);
  await page.locator('#lang-switch button[data-lang="zh"]').click(); await expect(page.locator(`#figure1 .f1g-mv[data-motion="${second.id}"]`)).toHaveText(second.label.zh);
  if (SHOTS) await page.locator('#figure1').screenshot({ path: `${SHOTS}/final_figure1_${second.id}.png` });
  expect(w.errors).toEqual([]);
});

