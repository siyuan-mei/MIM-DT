// V5 paired motion preview (one offline-encoded movie shared by the homepage Figure 2 and /demo/): inert until near view, one encoding
// requested, no WebGL/GLB/FEM before an explicit 3D action, frame-exact hand-over, explicit pause remembered, failure-safe.
import { test, expect, Page, BrowserContext } from '@playwright/test';
const SHOTS = process.env.SHOT_DIR;
const PAIR = /figure1\/paired\.(mp4|webm)(\?|$)/;
const ready = (p: Page) => p.waitForFunction(() => (window as any).__mimdt?.ready === true, null, { timeout: 60_000 });
const pv = (p: Page) => p.evaluate(() => { const o = (window as any).__mimdt.pairObj; const v = o.video as HTMLVideoElement;
  return { state: o.state, frame: o.displayedFrame(), userPaused: o.userPaused, src: v.currentSrc, t: v.currentTime, paused: v.paused }; });
async function instrument(ctx: BrowserContext, opts: { noWebGL?: boolean; saveData?: boolean } = {}) {
  await ctx.addInitScript((o) => {
    (window as any).__gl = 0; const g = HTMLCanvasElement.prototype.getContext;
    (HTMLCanvasElement.prototype as any).getContext = function (t: string, ...a: any[]) { if (/webgl/.test(t)) { (window as any).__gl++; if (o.noWebGL) return null; } return g.call(this, t, ...a); };
    if (o.saveData) Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    try { localStorage.removeItem('mimdt.lang'); } catch {}
  }, opts);
}
/** autoplay may already be running (visible + motion allowed): press play only when the movie is not playing */
const ensurePlaying = async (p: Page, btn: string) => {
  await p.locator(btn).scrollIntoViewIfNeeded();                       // the reader reaches the button; autoplay may start meanwhile
  await p.evaluate(() => { const o = (window as any).__mimdt.pairObj; if (o.state === 'poster' || o.state === 'paused') o.play(true); });
  await p.waitForFunction(() => (window as any).__mimdt.pairObj.state === 'playing', null, { timeout: 30_000 });
};
const track = (p: Page) => { const u: string[] = []; p.on('request', (r) => u.push(r.url())); return u; };
const reps = (u: string[]) => [...new Set(u.filter((x) => PAIR.test(x)).map((x) => x.match(PAIR)![1]))];

test('demo preview-only visit without WebGL: usable movie, one encoding, zero WebGL contexts, zero GLB/FEM before 3D', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await instrument(ctx, { noWebGL: true }); const p = await ctx.newPage(); const u = track(p);
  await p.goto('./demo/'); await ready(p);
  expect(await p.evaluate(() => (window as any).__mimdt.mode)).toBe('preview');
  await expect(p.locator('#pv-video')).toBeVisible(); await expect(p.locator('#hero')).toBeHidden();
  await ensurePlaying(p, '#pv-play');
  await p.waitForTimeout(600); const a = await pv(p); expect(a.paused).toBe(false); expect(a.t).toBeGreaterThan(0);
  await expect(p.locator('#pv-read')).toContainText('frame');
  // exactly one representation (MP4 where H.264 is supported, else WebM; range requests of one file count once)
  const mp4 = await p.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  expect(reps(u)).toEqual([mp4 ? 'mp4' : 'webm']); expect(a.src).toMatch(mp4 ? /\.mp4$/ : /\.webm$/);
  expect(await p.evaluate(() => (window as any).__gl)).toBe(0);
  expect(u.filter((x) => /\.glb(\?|$)|_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(x))).toEqual([]);
  expect(u.filter((x) => /three|hero|viewer/.test(x.split('/').pop() ?? '') && /\.js/.test(x))).toEqual([]);   // no viewer chunks
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/v5_demo_preview_playing.png` });
  await ctx.close();
});

test('poster → 3D at frame 42; after playback the displayed non-peak frame is handed over; end of loop maps to 109', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' }); await instrument(ctx); const p = await ctx.newPage();
  await p.goto('./demo/'); await ready(p);
  expect((await pv(p)).frame).toBe(42); expect((await pv(p)).state).toBe('poster');                // reduced motion: poster stays, it IS frame 42
  await expect(p.locator('#pv-read')).toContainText('frame 42');
  await p.locator('#pv-3d').click(); await p.waitForURL(/\?clip=uci_cycle_active&frame=42&paused=1/);
  await p.waitForFunction(() => (window as any).__mimdt.heroReady === true || (window as any).__mimdt.fallback, null, { timeout: 90_000 });
  if (!(await p.evaluate(() => (window as any).__mimdt.fallback))) { const s = await p.evaluate(() => (window as any).__mimdt.hero.snapshot()); expect(s.frame).toBe(42); expect(s.clip).toBe('uci_cycle_active'); expect(s.playing).toBe(false); }
  // after playback: a non-peak frame
  const p2 = await ctx.newPage(); await p2.goto('./demo/'); await ready(p2);
  await ensurePlaying(p2, '#pv-play');
  const before = await pv(p2); await p2.locator('#pv-play').click(); expect((await pv(p2)).userPaused, JSON.stringify(before)).toBe(true);
  await p2.evaluate(() => (window as any).__mimdt.pairObj.seekFrame(77)); await p2.waitForFunction(() => (window as any).__mimdt.pairObj.displayedFrame() === 77);
  await expect(p2.locator('#pv-read')).toContainText('frame 77');
  await p2.evaluate(() => { const v = (window as any).__mimdt.pairObj.video as HTMLVideoElement; v.currentTime = 2.199; });
  await p2.waitForFunction(() => (window as any).__mimdt.pairObj.displayedFrame() === 109);        // last encoded frame = solver frame 109
  await p2.evaluate(() => (window as any).__mimdt.pairObj.seekFrame(77)); await p2.waitForFunction(() => (window as any).__mimdt.pairObj.displayedFrame() === 77);
  await p2.locator('#pv-3d').click(); await p2.waitForURL(/frame=77&paused=1/);
  await p2.waitForFunction(() => (window as any).__mimdt.heroReady === true || (window as any).__mimdt.fallback, null, { timeout: 90_000 });
  if (!(await p2.evaluate(() => (window as any).__mimdt.fallback))) expect((await p2.evaluate(() => (window as any).__mimdt.hero.snapshot())).frame).toBe(77);
  await ctx.close();
});

test('homepage: method first, movie inert until near view, autoplay when visible, explicit pause remembered, tab hide/return, peak mode', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await instrument(ctx); const p = await ctx.newPage(); const u = track(p);
  await p.goto('./'); await ready(p);
  expect(await p.evaluate(() => [...document.querySelectorAll('main > figure, main > section')].map((e) => e.id).filter(Boolean).slice(0, 2))).toEqual(['method', 'paired']);
  expect(await p.locator('#f1-video source').first().getAttribute('src')).toBeNull();               // inert in the initial HTML
  await p.locator('#fig-paired .f1-vid').scrollIntoViewIfNeeded();
  await p.waitForFunction(() => (window as any).__mimdt.pairObj?.state === 'playing', null, { timeout: 30_000 });
  expect(reps(u).length).toBe(1);
  // explicit pause survives scrolling away and back
  await p.locator('#f1-play').click(); expect((await pv(p)).userPaused).toBe(true);
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(300); await p.locator('#fig-paired .f1-vid').scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
  expect((await pv(p)).paused).toBe(true);
  // tab hidden → pause; visible again → resumes (no explicit pause)
  await p.locator('#f1-play').click(); await p.waitForFunction(() => (window as any).__mimdt.pairObj.state === 'playing');
  const vis = (h: boolean) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (h ? 'hidden' : 'visible'), configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await vis(true); await p.waitForTimeout(200); expect((await pv(p)).paused).toBe(true);
  await vis(false); await p.waitForFunction(() => (window as any).__mimdt.pairObj.state === 'playing');
  // trace cursor follows the displayed frame; the 3D link carries it; peak-only panels are labelled
  await p.evaluate(() => (window as any).__mimdt.pairObj.pause(true)); await p.evaluate(() => (window as any).__mimdt.pairObj.seekFrame(21));
  await p.waitForFunction(() => (window as any).__mimdt.pairObj.displayedFrame() === 21);
  await expect(p.locator('#f1-vread')).toContainText('did not pass the numerical quality gate');         // frame 21 is an excluded QC frame
  await expect(p.locator('#f1-3d')).toHaveAttribute('href', /frame=21&paused=1/);
  await expect(p.locator('.f1-d .peak-badge')).toContainText('0.84'); await expect(p.locator('.f1-sec .peak-badge')).toContainText('0.84');
  await p.locator('#f1-peak').click(); await expect(p.locator('#fig-paired')).not.toHaveClass(/f1-motion/);
  await expect(p.locator('.f1-a img')).toBeVisible(); expect((await pv(p)).frame).toBe(42);
  await expect(p.locator('#f1-3d')).toHaveAttribute('href', /frame=42&paused=1/);
  if (SHOTS) await p.locator('#fig-paired').screenshot({ path: `${SHOTS}/v5_home_peak_mode.png` });
  await p.locator('#f1-peak').click(); await expect(p.locator('#fig-paired')).toHaveClass(/f1-motion/);
  // language switch: no reload, same decoded frame
  const t0 = (await pv(p)).t; await p.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(p.locator('.f1-vlab .lg-on')).toHaveText('激活开启 · a(t)'); await expect(p.locator('#f1-vread')).toContainText('第 42 帧');
  expect((await pv(p)).t).toBeCloseTo(t0, 3);
  await ctx.close();
});

test('reduced motion and data saver keep the poster until play; mobile layout; slow network', async ({ browser }) => {
  for (const o of [{ reducedMotion: 'reduce' as const }, { saveData: true }]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...('reducedMotion' in o ? { reducedMotion: o.reducedMotion } : {}) });
    await instrument(ctx, { saveData: 'saveData' in o }); const p = await ctx.newPage();
    await p.route(PAIR, async (r) => { await new Promise((res) => setTimeout(res, 800)); await r.continue(); });    // slow network
    await p.goto('./demo/'); await ready(p); await p.waitForTimeout(1500);
    const s = await pv(p); expect(s.state).toBe('poster'); expect(s.paused).toBe(true); expect(s.frame).toBe(42);
    const vb = (await p.locator('#pv-video').boundingBox())!; expect(vb.width).toBeGreaterThan(300); expect(vb.width).toBeLessThanOrEqual(390);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await ensurePlaying(p, '#pv-play');
    if (SHOTS && 'saveData' in o) await p.screenshot({ path: `${SHOTS}/v5_demo_preview_390.png` });
    await ctx.close();
  }
});

test('codec fallback picks the supported encoding; complete media failure leaves poster, localized controls and the 3D action', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await instrument(ctx); const p = await ctx.newPage(); const u = track(p);
  await p.route(/figure1\/paired\.mp4/, (r) => r.abort());                                         // H.264 unavailable → WebM
  await p.goto('./demo/'); await ready(p); await ensurePlaying(p, '#pv-play');
  expect((await pv(p)).src).toMatch(/\.webm$/); expect(reps(u)).toContain('webm');
  const p2 = await ctx.newPage(); await p2.route(PAIR, (r) => r.abort());
  await p2.goto('./demo/'); await ready(p2);
  await p2.evaluate(() => { const o = (window as any).__mimdt.pairObj; if (o.state === 'poster' || o.state === 'paused') o.play(true); });
  await p2.waitForFunction(() => (window as any).__mimdt.pairObj.state === 'failed', null, { timeout: 30_000 });
  await expect(p2.locator('#pv-play')).toBeDisabled(); await expect(p2.locator('#pv-play')).toContainText('poster shows the peak frame');
  await expect(p2.locator('#pv-video')).toHaveAttribute('poster', /paired_poster\.webp$/); await expect(p2.locator('#pv-3d')).toBeEnabled();
  await p2.locator('#lang-switch button[data-lang="zh"]').click(); await expect(p2.locator('#pv-play')).toContainText('海报为峰值帧');
  await ctx.close();
});

test('viewer deep links open the requested clip (or an identified fallback), never the UCI cycle as a stand-in', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await instrument(ctx); const p = await ctx.newPage();
  await p.goto('./demo/?clip=opencap_passive'); await ready(p);
  await p.waitForFunction(() => (window as any).__mimdt.heroReady === true || (window as any).__mimdt.fallback, null, { timeout: 90_000 });
  if (!(await p.evaluate(() => (window as any).__mimdt.fallback))) expect((await p.evaluate(() => (window as any).__mimdt.hero.snapshot())).clip).toBe('opencap_passive');
  await ctx.close();
  const c2 = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await instrument(c2, { noWebGL: true });
  for (const clip of ['opencap_passive', 'uci_full_active']) {
    const q = await c2.newPage(); const u = track(q); await q.goto(`./demo/?clip=${clip}`); await ready(q);
    await expect(q.locator('#hero-fallback')).toBeVisible(); await expect(q.locator('#hero-fallback')).toContainText(clip);
    await expect(q.locator('#preview')).toBeHidden(); expect(reps(u)).toEqual([]);                    // the UCI cycle movie is not offered instead
    await q.close();
  }
  const q = await c2.newPage(); await q.goto('./demo/?clip=uci_cycle_active&frame=60'); await ready(q);
  await expect(q.locator('#hero-fallback')).toContainText('60'); await expect(q.locator('#preview')).toBeVisible();
  await q.waitForFunction(() => (window as any).__mimdt.pairObj?.displayedFrame() === 60, null, { timeout: 30_000 });
  await c2.close();
});
