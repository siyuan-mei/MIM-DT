import { test, expect, Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const SHOTS = process.env.SHOT_DIR;
const shot = async (p: Page, name: string, sel?: string) => { if (!SHOTS) return; if (sel) await p.locator(sel).screenshot({ path: `${SHOTS}/${name}.png` }); else await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

function watch(page: Page) {
  const errors: string[] = []; const failed: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // requests aborted by the test's own navigation (net::ERR_ABORTED) are not failures; HTTP >= 400 is caught below
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) failed.push(`${r.failure()?.errorText} ${r.url()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  return { errors, failed };
}
const clean = (e: string[]) => e.filter((x) => !/WebGL|GPU stall|swiftshader|GL Driver/i.test(x));
async function missing(page: Page) { return page.evaluate(() => [...((window as any).__mimdtMissingI18n ?? [])]); }
const ready = (page: Page) => page.waitForFunction(() => (window as any).__mimdt?.heroReady === true, null, { timeout: 90_000 });
const snap = (page: Page) => page.evaluate(() => (window as any).__mimdt.hero.snapshot());

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

/** Readback of the DRAWN VL surface: undo the renderer's femur transform once and compare with the decoded exported frame. */
async function readback(page: Page, clip: string, frames: number[]) {
  return page.evaluate(async ({ clip, frames }) => {
    const h = (window as any).__mimdt.hero; await h.setClip(clip); h.pause();
    const c = await (await fetch(`../demo-data/clips/${clip}.json`)).json();
    const q = new Int16Array(await (await fetch(`../demo-data/${c.vl.bin}`)).arrayBuffer());
    const V0: number[] = (await (await fetch('../demo-data/deformation/vl_surface.json')).json()).V0_femur_frame.flat();
    const n = V0.length / 3, idx = [0, 1, 250, 500, 751, 1000, 1250, n - 1];
    const inv = (M: number[]) => { // rigid 4x4, column-major (THREE.toArray): world = R x + t  ->  x = R^T (w - t)
      const R = [[M[0], M[4], M[8]], [M[1], M[5], M[9]], [M[2], M[6], M[10]]], t = [M[12], M[13], M[14]];
      return (w: number[]) => [0, 1, 2].map((j) => R[0][j] * (w[0] - t[0]) + R[1][j] * (w[1] - t[1]) + R[2][j] * (w[2] - t[2]));
    };
    const out: any[] = [];
    for (const f of frames) {
      h.setFrame(f);
      const W: number[][] = h.drawnWorld(idx), M: number[] = h.femurWorld(), u = inv(M);
      const exp = idx.map((k) => [0, 1, 2].map((d) => V0[3 * k + d] + q[f * 3 * n + 3 * k + d] * c.vl.scale_m));
      const once = W.map(u), twice = once.map(u);
      const err = (A: number[][], B: number[][]) => Math.max(...A.map((a, i) => Math.hypot(a[0] - B[i][0], a[1] - B[i][1], a[2] - B[i][2])));
      const th = 0.01745, rot = exp.map((p) => [Math.cos(th) * p[0] - Math.sin(th) * p[1] + 0.001, Math.sin(th) * p[0] + Math.cos(th) * p[1], p[2]]);  // synthetic rigid motion (1°, 1 mm)
      out.push({ f, knee: c.knee_deg[f], a: c.activation ? c.activation[f] : 0, err_once_m: err(once, exp), err_identity_m: err(W, exp), err_twice_m: err(twice, exp),
        err_synthetic_rigid_m: err(once, rot), femur: M, local: once, tol_m: c.vl.tolerance_m });
    }
    return out;
  }, { clip, frames });
}

test('demo: exact FEM frames in 3D, controls, readback of drawn frames, language keeps state', async ({ page }) => {
  const w = watch(page); const t0 = Date.now();
  await page.goto('./demo/?paused');
  await expect(page.locator('.topbar .brand')).toHaveText('MIM-DT');
  await expect(page.locator('.pagenav a.pn')).toHaveText(['Report', 'Interactive Demo', 'Exp Logs', 'Code']);
  await expect(page.locator('#lang-switch button')).toHaveCount(2);
  await ready(page); const readyMs = Date.now() - t0;
  await expect(page.locator('.hero-vp canvas')).toHaveCount(2);           // desktop: main view + femur-fixed inset (created on demand)
  await expect(page.locator('.hero-prov')).toContainText('simulated VL');
  await expect(page.locator('#hero-fallback')).toBeHidden();
  await shot(page, 'v4_en_demo');
  const idx = await page.evaluate(() => { const c = (window as any).__mimdt.hero.cur; const a: number[] = c.activation;
    let lo = 0, hi = 0; a.forEach((x, i) => { if (x < a[lo]) lo = i; if (x > a[hi]) hi = i; }); return { lo, hi, n: a.length }; });
  // ---- readback (active clip): drawn surface == exported frame within float error; negative controls must fail
  const rb = await readback(page, 'uci_cycle_active', [idx.lo, idx.hi]);
  for (const r of rb) {
    expect(r.err_once_m).toBeLessThan(2e-6);                 // bone transform applied exactly once; geometry = exported frame
    expect(r.err_identity_m).toBeGreaterThan(1e-2);          // not undoing the parent transform is detected
    expect(r.err_twice_m).toBeGreaterThan(1e-2);             // a duplicated parent transform would be detected
    expect(r.err_synthetic_rigid_m).toBeGreaterThan(5e-4);   // a 1°/1 mm rigid change of the surface is detected
  }
  // active geometry changes between low and high activation (femur frame) — not a static buffer
  const dLocal = Math.max(...rb[0].local.map((p: number[], i: number) => Math.hypot(p[0] - rb[1].local[i][0], p[1] - rb[1].local[i][1], p[2] - rb[1].local[i][2])));
  expect(dLocal).toBeGreaterThan(1e-3);
  // pose/activation decoupling: passive control at the same frame has identical bones, different VL
  const rp = await readback(page, 'uci_cycle_passive', [idx.hi]);
  expect(rp[0].err_once_m).toBeLessThan(2e-6);
  expect(Math.max(...rp[0].femur.map((x: number, i: number) => Math.abs(x - rb[1].femur[i])))).toBeLessThan(1e-9);
  const dAP = Math.max(...rp[0].local.map((p: number[], i: number) => Math.hypot(p[0] - rb[1].local[i][0], p[1] - rb[1].local[i][1], p[2] - rb[1].local[i][2])));
  expect(dAP).toBeGreaterThan(1e-3);
  // ---- ordinary UI path: play/scrub/keyboard; cursor and geometry move together
  await page.locator('.seg button[data-mode="active"]').click();
  const pos = async () => page.evaluate(() => (window as any).__mimdt.hero.drawnWorld([300])[0]);
  const scrub = page.locator('.hero-scrub');
  await scrub.fill(String(idx.lo)); const pLo = await pos(); const cLo = await page.locator('.hero-strip line.chart-cursor').first().getAttribute('x1');
  await scrub.fill(String(idx.hi)); const pHi = await pos(); const cHi = await page.locator('.hero-strip line.chart-cursor').first().getAttribute('x1');
  expect(Math.hypot(pHi[0] - pLo[0], pHi[1] - pLo[1], pHi[2] - pLo[2])).toBeGreaterThan(1e-4); expect(cHi).not.toBe(cLo);
  await page.locator('.hero-vp').focus(); await page.keyboard.press('Home'); expect((await snap(page)).frame).toBe(0);
  await page.keyboard.press('ArrowRight'); expect((await snap(page)).frame).toBe(1);
  await page.keyboard.press('Space'); expect((await snap(page)).playing).toBe(true);
  const f0 = (await snap(page)).frame; await page.waitForTimeout(1500); const f1 = (await snap(page)).frame; expect(f1).not.toBe(f0);
  const fr0 = await page.evaluate(() => (window as any).__mimdt.hero.main.frames); await page.waitForTimeout(2000);
  const fps = ((await page.evaluate(() => (window as any).__mimdt.hero.main.frames)) - fr0) / 2;
  await page.keyboard.press('Space'); expect((await snap(page)).playing).toBe(false);
  // passive/active switch keeps time and camera
  const sA = await snap(page); await page.locator('.seg button[data-mode="passive"]').click(); const sP = await snap(page);
  expect(sP.clip).toBe('uci_cycle_passive'); expect(sP.cam).toEqual(sA.cam); expect(Math.abs(sP.time - sA.time)).toBeLessThan(0.021);
  await expect(page.locator('.hero-prov')).toContainText('activation set to 0');
  await page.locator('.seg button[data-mode="active"]').click();
  // optional layers on demand
  await page.locator('.hero-more summary').click();
  await page.locator('input[data-opt="ghost"]').check(); await page.locator('select[data-opt="color"]').selectOption('disp');
  await shot(page, 'v4_en_demo_options', '.hero');
  // language switch keeps every piece of state
  const before = await snap(page);
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('.pagenav a.pn').first()).toHaveText('报告');
  expect(await snap(page)).toEqual(before);
  await shot(page, 'v4_zh_demo');
  await page.locator('#lang-switch button[data-lang="en"]').click(); expect(await snap(page)).toEqual(before);
  // squat (passive, other action): reframes, provenance changes
  await page.locator('.seg button[data-action="opencap"]').click();
  await expect(page.locator('.hero-prov')).toContainText('OpenCap'); expect((await snap(page)).clip).toBe('opencap_passive');
  await expect(page.locator('.hero-strip svg')).toHaveCount(1);       // no activation strip for a passive clip
  // retained tools on demand: static anatomy viewer and FEM state lab
  await page.locator('#x-anatomy summary').click(); await page.waitForFunction(() => (window as any).__mimdt.twinReady === true, null, { timeout: 90_000 });
  expect(await missing(page)).toEqual([]);
  const perf = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const r = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return { domContentLoaded_ms: n.domContentLoadedEventEnd, transferred_bytes: r.reduce((s, x) => s + (x.transferSize || 0), 0) + (n.transferSize || 0),
      js_heap_MB: ((performance as any).memory?.usedJSHeapSize ?? 0) / 1048576, renderer: (() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl!.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })() }; });
  const out = { ...perf, hero_ready_ms: readyMs, playback_fps_software_webgl: fps, readback: rb.map((r) => ({ frame: r.f, knee_deg: r.knee, activation: r.a, err_once_m: r.err_once_m,
    err_identity_m: r.err_identity_m, err_twice_m: r.err_twice_m, err_synthetic_rigid_m: r.err_synthetic_rigid_m })), active_vs_passive_max_mm: dAP * 1e3, low_vs_high_activation_max_mm: dLocal * 1e3 };
  if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, JSON.stringify(out, null, 1));
  expect(w.failed).toEqual([]); expect(clean(w.errors)).toEqual([]);
});

test('demo: fallbacks (no WebGL, failed assets, reduced motion), hand-over frame, rapid clip switching', async ({ page, browser }) => {
  await page.goto('./demo/?nowebgl');                                       // explicit viewer request without WebGL: identified fallback = the same cycle's movie
  await expect(page.locator('#hero-fallback')).toBeVisible(); await expect(page.locator('#hero-fallback')).toContainText('WebGL');
  await expect(page.locator('#pv-video')).toBeVisible();
  await shot(page, 'v4_demo_nowebgl');
  const base = new URL('../', page.url()).href;
  // failed asset -> same video fallback, no crash
  const p2 = await browser.newPage();
  await p2.route('**/clips/*_vl.bin', (r) => r.abort());
  await p2.goto(base + 'demo/?clip=uci_cycle_active'); await expect(p2.locator('#hero-fallback')).toBeVisible({ timeout: 60_000 }); await p2.close();
  // reduced motion: interactive but not auto-playing
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1200, height: 800 } }); const p3 = await ctx.newPage();
  await p3.goto(base + 'demo/?clip=uci_cycle_active'); await ready(p3); expect((await snap(p3)).playing).toBe(false); await ctx.close();
  // hand-over from Figure 1: clip and frame are kept, shown still
  const p4 = await browser.newPage(); await p4.goto(base + 'demo/?clip=uci_cycle_active&frame=42'); await ready(p4);
  const s4 = await snap(p4); expect(s4.clip).toBe('uci_cycle_active'); expect(s4.frame).toBe(42); expect(s4.playing).toBe(false);
  // rapid selection: the slower, EARLIER request must not replace the later one
  await p4.route('**/clips/uci_full_active.json', async (r) => { await new Promise((res) => setTimeout(res, 2500)); await r.continue(); });
  await p4.locator('.seg button[data-action="uci_full"]').click();
  await p4.locator('.seg button[data-action="opencap"]').click();
  await p4.waitForTimeout(4000);
  expect((await snap(p4)).clip).toBe('opencap_passive');
  await expect(p4.locator('.seg button[data-action="opencap"]')).toHaveAttribute('aria-pressed', 'true');
  await p4.close();
  // phone: the femur-fixed inset is not mounted until requested (one WebGL context)
  const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p5 = await ctx5.newPage();
  await p5.goto(base + 'demo/?paused'); await ready(p5); await expect(p5.locator('.hero-vp canvas')).toHaveCount(1);
  const ov = await p5.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); expect(ov).toBeLessThanOrEqual(0);
  await shot(p5, 'v4_demo_mobile_390');
  for (const w of [340, 320]) {                       // margin for wider fallback fonts (CI runner): the bar must still fit
    await p5.setViewportSize({ width: w, height: 844 }); await p5.waitForTimeout(100);
    expect(await p5.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  await ctx5.close();
  // explorer deep links open their panel
  await page.goto('./demo/#x-lab'); await expect(page.locator('#x-lab')).toHaveAttribute('open', '');
});

test('demo: viewer geometry is reserved and stable — clip switching, playback and options do not move the sections below', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./demo/?clip=uci_cycle_active&paused');
  await page.waitForFunction(() => (window as any).__mimdt?.heroReady === true || (window as any).__mimdt?.fallback, null, { timeout: 90_000 });
  test.skip(!!(await page.evaluate(() => (window as any).__mimdt.fallback)), 'no WebGL');
  const r = () => page.locator('#explore').evaluate((e) => { const b = e.getBoundingClientRect(); return [b.top + scrollY, b.height]; });
  const r0 = await r(); const shifts: number[] = [];
  for (const a of ['opencap', 'uci_full', 'uci_cycle']) { const b = page.locator(`.seg button[data-action="${a}"]`); if (await b.count()) { await b.click(); await page.waitForTimeout(1500); shifts.push(Math.abs((await r())[0] - r0[0])); } }
  await page.evaluate(() => (window as any).__mimdt.hero.play()); await page.waitForTimeout(800); shifts.push(Math.abs((await r())[0] - r0[0]));
  expect(Math.max(...shifts), JSON.stringify(shifts)).toBeLessThanOrEqual(2);
});

