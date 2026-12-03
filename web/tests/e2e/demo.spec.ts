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

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

test('product demo: six sections, twin, signals, lab, language switch keeps state', async ({ page }) => {
  const w = watch(page); const t0 = Date.now();
  await page.goto('./');
  for (const id of ['s0', 's1', 's2', 's3', 's4', 's5']) await expect(page.locator(`#${id}`)).toBeVisible();
  await expect(page.locator('.pagenav a[href="proposal/"]')).toBeVisible();
  await expect(page.locator('.pagenav a[href="docs/"]')).toBeVisible();
  await page.waitForFunction(() => (window as any).__mimdt?.twinReady === true, null, { timeout: 90_000 });
  const tReady = Date.now() - t0;
  await shot(page, 'v2_en_first_screen');
  // anatomy interaction
  await page.locator('.tw-tabs button').nth(1).click();
  await page.locator('.tw-struct .tissue-bone input').uncheck(); await page.locator('.tw-struct .tissue-bone input').check();
  await page.locator('.tw-struct .slist a', { hasText: 'Rectus femoris' }).click();
  await expect(page.locator('.tw-sel h3')).toContainText('Rectus femoris');
  // motion with synchronized EMG
  await page.locator('.tw-bar select').first().selectOption('uci_seated_extension');
  await expect(page.locator('#s2-signals .chart-box').nth(3)).toBeVisible({ timeout: 30_000 });
  await page.locator('.tw-bar .scrub').fill('420'); await page.locator('.tw-bar .scrub').dispatchEvent('input');
  await expect(page.locator('.tw-bar .readout')).toContainText('knee');
  const before = await page.evaluate(() => (window as any).__mimdt.twin.snapshot());
  // FPS during playback (software WebGL here — NOT an integrated-GPU measurement)
  await page.locator('.tw-bar button.primary').click();
  const f0 = await page.evaluate(() => (window as any).__mimdt.twin.viewer.frames); await page.waitForTimeout(3000);
  const f1 = await page.evaluate(() => (window as any).__mimdt.twin.viewer.frames);
  await page.locator('.tw-bar button.primary').click();
  const st = await page.evaluate(() => (window as any).__mimdt.twin.snapshot());
  await shot(page, 'v2_en_twin', '#s0');
  await page.locator('#s2').scrollIntoViewIfNeeded(); await shot(page, 'v2_en_s2', '#s2');
  // language switch preserves state
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const after = await page.evaluate(() => (window as any).__mimdt.twin.snapshot());
  expect(after).toEqual(st);
  await expect(page.locator('#s1 h2')).toContainText('个体化解剖重建');
  await expect(page.locator('.tw-sel h3, .tw-panel h3').first()).toBeVisible();
  await page.locator('#s0').scrollIntoViewIfNeeded(); await shot(page, 'v2_zh_twin', '#s0');
  for (const id of ['s1', 's3', 's4', 's5']) { await page.locator(`#${id}`).scrollIntoViewIfNeeded(); await page.waitForTimeout(600); await shot(page, `v2_zh_${id}`, `#${id}`); }
  await page.waitForFunction(() => (window as any).__mimdt?.labReady === true, null, { timeout: 60_000 });
  await page.locator('#lab-root .tw-tabs button').nth(2).click();
  const knee = page.locator('#lab-root input[type=range]').nth(0); await knee.fill('0'); await knee.dispatchEvent('input');
  const act = page.locator('#lab-root input[type=range]').nth(1); const mx = await act.getAttribute('max'); await act.fill(mx ?? '0'); await act.dispatchEvent('input');
  await expect(page.locator('#lab-root .tw-panel')).toContainText('ArtiSynth');
  await shot(page, 'v2_zh_lab', '#s3');
  await page.locator('#lang-switch button[data-lang="en"]').click();
  for (const id of ['s1', 's3', 's4', 's5']) { await page.locator(`#${id}`).scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await shot(page, `v2_en_${id}`, `#${id}`); }
  expect(await missing(page)).toEqual([]);
  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as any; const res = performance.getEntriesByType('resource') as any[];
    return { domContentLoaded_ms: nav?.domContentLoadedEventEnd, load_ms: nav?.loadEventEnd, transferred_bytes: res.reduce((a, r) => a + (r.transferSize || r.encodedBodySize || 0), 0),
      js_heap_MB: (performance as any).memory ? (performance as any).memory.usedJSHeapSize / 2 ** 20 : null };
  });
  const out = { ...perf, twin_ready_ms: tReady, playback_fps_software_webgl: (f1 - f0) / 3, before_play: before, ua: await page.evaluate(() => navigator.userAgent),
    renderer: await page.evaluate(() => { const g = (window as any).__mimdt.twin.viewer.renderer.getContext(); const d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; }) };
  console.log('PERF ' + JSON.stringify(out));
  if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, JSON.stringify(out, null, 1));
  expect(w.failed).toEqual([]); expect(clean(w.errors)).toEqual([]);
});

test('research proposal and technical documentation, both languages', async ({ page }) => {
  const w = watch(page);
  await page.goto('./proposal/');
  await page.waitForFunction(() => (window as any).__mimdt?.ready === true);
  for (const id of ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8']) await expect(page.locator(`#${id}`)).toBeAttached();
  await expect(page.locator('#r7 .gantt svg')).toBeVisible();
  await shot(page, 'v2_en_proposal');
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('#r1 h2')).toContainText('总体架构');
  await page.locator('#r4').scrollIntoViewIfNeeded(); await shot(page, 'v2_zh_proposal_r4');
  expect(await missing(page)).toEqual([]);
  await page.goto('./docs/');
  await page.waitForFunction(() => (window as any).__mimdt?.ready === true);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');   // language choice persists across pages
  await expect(page.locator('#doc-list a', { hasText: 'research_log.md' })).toBeVisible();
  await expect(page.locator('#trace-root table')).toBeVisible();
  await expect(page.locator('#validation-root table').first()).toBeVisible();
  await shot(page, 'v2_zh_docs');
  expect(await missing(page)).toEqual([]);
  await page.goto('./report.html#validation'); await page.waitForURL(/docs\/(#validation)?$/);
  await page.goto('./#validation'); await expect(page).toHaveURL(/#s4$/);
  expect(w.failed).toEqual([]); expect(clean(w.errors)).toEqual([]);
});

test('responsive layouts: laptop and mobile', async ({ page }) => {
  for (const [wd, ht, name] of [[1366, 768, 'laptop_1366'], [390, 844, 'mobile_390']] as const) {
    await page.setViewportSize({ width: wd, height: ht });
    await page.goto('./'); await page.waitForFunction(() => (window as any).__mimdt?.twinReady === true, null, { timeout: 90_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) console.log('OVERFLOW', await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 8).map((e) => `${e.tagName}.${(e as HTMLElement).className}`.slice(0, 80))));
    expect(overflow, `horizontal overflow at ${wd}px`).toBeLessThanOrEqual(1);
    await shot(page, `v2_${name}`);
  }
});
