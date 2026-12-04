import { test, expect, Page } from '@playwright/test';
import { methodGeometry } from './helpers';
const SHOTS = process.env.SHOT_DIR;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
function watch(page: Page) {
  const errors: string[] = []; const failed: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) failed.push(`${r.failure()?.errorText} ${r.url()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  return { errors, failed };
}
const missing = (page: Page) => page.evaluate(() => [...((window as any).__mimdtMissingI18n ?? [])]);
const ready = (page: Page) => page.waitForFunction(() => (window as any).__mimdt?.ready === true);

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

test('proposal: short default report, method figure (report variant), four answers with working links, disclosures', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./proposal/'); await ready(page);
  // every V4 anchor still exists (now inside disclosures) next to the new default sections
  for (const id of ['summary', 'arch', 'answers', 'ans-q1', 'ans-q2', 'ans-q3', 'ans-q4', 'scope', 'more', 'links', 'summary-full', 'methods', 'data', 'experiments', 'results', 'res-anat', 'res-mech', 'res-num', 'res-sw',
    'discussion', 'validation', 'xref', 'appendix', 'crosswalk', 'q1', 'q2', 'q3', 'q4', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'plan', 'budget']) await expect(page.locator(`#${id}`)).toBeAttached();
  await expect(page.locator('.pagenav a')).toHaveText(['Report', 'Interactive Demo', 'Exp Logs', 'Code']);
  // reading path: few headings and a short visible text by default
  const path = await page.evaluate(() => ({ h2: document.querySelectorAll('main h2').length, chars: (document.querySelector('main') as HTMLElement).innerText.replace(/\s/g, '').length }));
  expect(path.h2).toBeLessThanOrEqual(6); expect(path.chars).toBeLessThan(9000);
  // shared method graph, report variant: tools + proposed lane, readable in the narrower report column
  await expect(page.locator('#arch .mf-report .mf-g')).toHaveCount(5); await expect(page.locator('#arch .mf-prop')).toHaveCount(3);
  await expect(page.locator('#arch')).toContainText('ArtiSynth');
  const m = await methodGeometry(page, '#arch');
  expect(m.minLabel).toBeGreaterThanOrEqual(14); expect(m.minTitle).toBeGreaterThanOrEqual(16); expect(m.over).toEqual([]); expect(m.overlaps).toEqual([]); expect(m.cross).toEqual([]); expect(m.routed).toBe(11);
  // four answers: numbers filled, implementation (GitHub, audited commit) and evidence links
  await expect(page.locator('#summary')).toContainText('16.5 mm'); await expect(page.locator('#ans-q3')).toContainText('16.49 mm');
  for (const q of [1, 2, 3, 4]) {
    const a = page.locator(`#ans-q${q}`); await expect(a).not.toContainText('—');
    await expect(a.locator('a[href*="github.com/siyuan-mei/MIM-DT/blob/5a1505debcc9ff82ad21b722ea878161f3f8b2ed/"]').first()).toBeAttached();
    await expect(a.locator('a[href^="../logs/#E"]').first()).toBeAttached();
  }
  await expect(page.locator('#ans-q4')).toContainText('2.03 mm');
  // a direct link opens its disclosure
  await page.goto('./proposal/#plan'); await ready(page);
  await expect(page.locator('#d7')).toHaveAttribute('open', ''); await expect(page.locator('#plan-table tbody tr')).toHaveCount(8); await expect(page.locator('#plan-table')).toBeVisible();
  await page.goto('./proposal/#q1'); await ready(page); await expect(page.locator('#q1 table.pp-card')).toBeVisible();
  await expect(page.locator('#budget-tables table')).toHaveCount(3);
  if (SHOTS) { await page.locator('#arch').screenshot({ path: `${SHOTS}/v5_en_report_method.png` }); }
  // crosswalk links land on their anchors and open them
  await page.goto('./proposal/#crosswalk'); await ready(page);
  await page.locator('#crosswalk a[href="#q3"]').first().click(); await expect(page).toHaveURL(/#q3$/); await expect(page.locator('#q3')).toHaveAttribute('open', '');
  // language switch keeps the reading position and the open disclosure
  const before = await page.locator('#q3').evaluate((e) => e.getBoundingClientRect().top);
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('#q3 summary')).toContainText('形变'); await expect(page.locator('#q3')).toHaveAttribute('open', '');
  const after = await page.locator('#q3').evaluate((e) => e.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(40);
  await expect(page.locator('#ans-q1 .pp-links')).toContainText('实现'); await expect(page.locator('#ans-q1 .pp-links')).toContainText('实验依据');
  await expect(page.locator('.pagenav a').nth(2)).toHaveText('实验日志');
  await page.evaluate(() => scrollTo(0, 0)); await shot(page, 'v5_zh_report_first');
  expect(await missing(page)).toEqual([]);
  expect(w.failed).toEqual([]); expect(w.errors).toEqual([]);
});

test('proposal: legacy anchors redirect; phone layout has no horizontal overflow', async ({ page }) => {
  await page.goto('./proposal/#r7'); await ready(page);
  await expect(page).toHaveURL(/#plan$/);
  await page.goto('./proposal/#r2'); await ready(page);
  await expect(page).toHaveURL(/#d2$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./proposal/#q2'); await ready(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, 'v5_mobile_report');
  const m = await methodGeometry(page, '#arch'); expect(m.minLabel).toBeGreaterThanOrEqual(14); expect(m.over).toEqual([]); expect(m.cross).toEqual([]);
});
