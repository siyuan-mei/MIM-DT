// V5 theme: every route follows the OS light/dark preference at first paint and after a live change (document, toolbar, controls,
// method nodes, Q frames, charts, WebGL clear colours); contrast of normal text ≥ 4.5:1; 3D state survives a scheme change.
import { test, expect, Page } from '@playwright/test';
const SHOTS = process.env.SHOT_DIR;
const ROUTES: [string, string][] = [['home', './'], ['demo', './demo/?clip=uci_cycle_active&frame=42&nowebgl'], ['proposal', './proposal/'], ['logs', './logs/']];
const LIGHT = 'rgb(255, 255, 255)', DARK = 'rgb(20, 24, 30)';
const ready = (page: Page) => page.waitForFunction(() => (window as any).__mimdt?.ready === true || (window as any).__mimdt?.fallback || (window as any).__mimdt?.heroReady, null, { timeout: 90_000 }).catch(() => {});
const surfaces = (page: Page) => page.evaluate(() => {
  const bg = (s: string) => { const e = document.querySelector(s); return e ? getComputedStyle(e).backgroundColor : null; };
  const rgb = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  const lum = (c: string) => { const v = rgb(c).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const body = getComputedStyle(document.body); const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
  const pad = (h: string) => { const t = document.createElement('span'); t.style.color = h; document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; };
  return { body: body.backgroundColor, fg: body.color, bar: bg('.topbar'), pn: bg('.pn'), langOn: bg('.lang-btn[aria-pressed="true"]'), node: bg('#method [data-mf]'), q1: bg('#q1.qsec'),
    contrast: ratio(body.color, body.backgroundColor), mutedContrast: ratio(pad(muted), body.backgroundColor) };
});

for (const [name, path] of ROUTES) test(`theme: ${name} follows the OS at first paint and after live changes`, async ({ browser }) => {
  for (const start of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ colorScheme: start, viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage();
    const errs: string[] = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(path); await ready(page);
    const s0 = await surfaces(page);
    expect(s0.body).toBe(start === 'light' ? LIGHT : DARK); expect(s0.bar).toBe(s0.body); if (s0.pn) expect(s0.pn).toBe(s0.body);
    expect(s0.contrast).toBeGreaterThanOrEqual(4.5); expect(s0.mutedContrast).toBeGreaterThanOrEqual(4.5);
    if (s0.node) expect(s0.node).toBe(s0.body);
    if (start === 'light') {                                                             // live light → dark → light on the open page
      await page.emulateMedia({ colorScheme: 'dark' }); const s1 = await surfaces(page);
      expect(s1.body).toBe(DARK); expect(s1.bar).toBe(DARK); expect(s1.langOn).not.toBe(s0.langOn); if (s1.q1) expect(s1.q1).not.toBe(s0.q1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/v5_${name}_live_dark.png` });
      await page.emulateMedia({ colorScheme: 'light' }); expect((await surfaces(page)).body).toBe(LIGHT);
    }
    expect(errs).toEqual([]); await ctx.close();
  }
});

test('theme: WebGL demo clear colours follow the OS live; clip, frame and camera are kept', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage();
  await page.goto('./demo/?clip=uci_cycle_active&frame=42');
  await page.waitForFunction(() => (window as any).__mimdt?.heroReady === true || (window as any).__mimdt?.fallback, null, { timeout: 90_000 });
  test.skip(!!(await page.evaluate(() => (window as any).__mimdt.fallback)), 'no WebGL in this browser');
  const st = () => page.evaluate(() => ({ c: (window as any).__mimdt.hero.clearColors(), s: (window as any).__mimdt.hero.snapshot() }));
  const a = await st(); expect(a.c.main).toBe('#edf1f4');
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(200); const b = await st();
  expect(b.c.main).toBe('#212a33'); if (b.c.inset) expect(b.c.inset).toBe('#29333d');
  expect(b.s).toEqual(a.s);                                                                // time, clip, camera, overlays unchanged
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/v5_demo_webgl_dark.png` });
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(200); expect((await st()).c.main).toBe('#edf1f4');
  await ctx.close();
});
