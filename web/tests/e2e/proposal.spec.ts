import { test, expect, Page } from '@playwright/test';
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

test('proposal: anchors, header, architecture, plan, both languages, reading position kept', async ({ page }) => {
  const w = watch(page);
  await page.goto('./proposal/'); await ready(page);
  for (const id of ['summary', 'data', 'arch', 'experiments', 'results', 'res-anat', 'res-mech', 'res-num', 'res-sw', 'discussion', 'validation', 'xref', 'appendix', 'crosswalk', 'q1', 'q2', 'q3', 'q4', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'plan', 'budget']) await expect(page.locator(`#${id}`)).toBeAttached();
  const nav = page.locator('.pagenav a');
  await expect(nav).toHaveText(['Report', 'Interactive Demo', 'Exp Logs', 'Code']);
  await expect(page.locator('.pagenav a[href="../logs/"]')).toHaveCount(1);
  await expect(page.locator('#arch .mfig-wide svg .m-lane')).toHaveCount(3);                 // anatomy, signals, proposed (separate lane)
  await expect(page.locator('#arch .mfig-wide svg .m-prop')).toHaveCount(4);                 // proposed extensions drawn apart from the implemented flow
  await expect(page.locator('#arch .mfig-wide svg text', { hasText: 'validated lookup' })).toHaveCount(0);   // V3 ambiguity removed
  // report numbers are filled from the shared result files (no '—' placeholders left in the head sections)
  await expect(page.locator('#summary p').first()).not.toContainText('—');
  for (const id of ['res-anat', 'res-mech', 'res-num']) await expect(page.locator(`#${id} + p`)).not.toContainText(' — ');
  await expect(page.locator('#summary')).toContainText('16.5 mm');
  await expect(page.locator('#plan-table tbody tr')).toHaveCount(8);
  await expect(page.locator('#budget-tables table')).toHaveCount(3);
  await expect(page.locator('#q1 table.pp-card')).toBeVisible();
  if (SHOTS) { await page.locator('#arch .pp-arch').screenshot({ path: `${SHOTS}/v4_en_report_fig2.png` }); await page.locator('#d7').screenshot({ path: `${SHOTS}/v4_en_report_plan.png` }); }
  // crosswalk links land on their anchors
  await page.locator('#crosswalk a[href="#q3"]').first().click(); await expect(page).toHaveURL(/#q3$/);
  await shot(page, 'v4_en_report_q3');
  // language switch keeps the reading position (q3 stays at the top)
  const before = await page.locator('#q3').evaluate((e) => e.getBoundingClientRect().top);
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('#q3 h2')).toContainText('形变');
  const after = await page.locator('#q3').evaluate((e) => e.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(40);
  await expect(page.locator('.pagenav a').nth(2)).toHaveText('实验日志');
  await expect(page.locator('#plan-table tbody tr').first()).toContainText('伦理');
  await shot(page, 'v4_zh_report_q3');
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
  await shot(page, 'v4_mobile_report');
});
