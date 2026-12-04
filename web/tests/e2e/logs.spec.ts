import { test, expect, Page } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
const SHOTS = process.env.SHOT_DIR;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
const clean = (e: string[]) => e.filter((x) => !/WebGL|GPU stall|swiftshader|GL Driver/i.test(x));
const missing = (page: Page) => page.evaluate(() => [...((window as any).__mimdtMissingI18n ?? [])]);
function watch(page: Page) {
  const errors: string[] = []; const failed: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) failed.push(`${r.failure()?.errorText} ${r.url()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  return { errors, failed };
}
const ready = (page: Page) => page.waitForFunction(() => (window as any).__mimdt?.ready === true);

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { if (!sessionStorage.getItem('__mimdt_init')) { localStorage.removeItem('mimdt.lang'); sessionStorage.setItem('__mimdt_init', '1'); } } catch {} }); });

test('exp logs: index, filters, details, language switch keeps filter and position', async ({ page }) => {
  const w = watch(page);
  await page.goto('./logs/'); await ready(page);
  const rows = page.locator('#lg-index tbody tr');
  expect(await rows.count()).toBeGreaterThanOrEqual(22);
  for (const id of ['E01', 'E05', 'E12', 'E15', 'E16', 'E22']) await expect(page.locator(`section#${id}`)).toBeAttached();
  // failed runs, sensitivity and blocker records are shown
  const e12 = page.locator('section#E12');
  await expect(e12).toContainText('act_a1.0'); await expect(e12).toContainText('mesh_h10'); await expect(e12.locator('.lg-blk')).toBeVisible();
  await expect(page.locator('#lg-index a[href="#E12"]').first()).toBeVisible();
  await shot(page, 'v3_logs_en');
  // filter: failed → E05 visible, E06 hidden
  await page.selectOption('#lg-f-status', 'failed');
  await expect(page.locator('#lg-index tr[data-id="E05"]')).toBeVisible();
  await expect(page.locator('#lg-index tr[data-id="E06"]')).toBeHidden();
  await expect(page.locator('section#E06')).toBeHidden();
  const nFailed = await page.evaluate(() => (window as any).__mimdt.n());
  expect(nFailed).toBeGreaterThan(0);
  // language switch keeps filter state and reading position
  await page.locator('section#E05').scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => document.getElementById('E05')!.getBoundingClientRect().top);
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#lg-f-status')).toHaveValue('failed');
  await expect(page.locator('section#E06')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__mimdt.n())).toBe(nFailed);
  const after = await page.evaluate(() => document.getElementById('E05')!.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(40);
  await expect(page.locator('section#E05 h3')).toContainText('失败分析');
  expect(await missing(page)).toEqual([]);
  await page.click('#lg-f-reset');
  await expect(page.locator('#lg-index tr[data-id="E06"]')).toBeVisible();
  await page.locator('#handover').scrollIntoViewIfNeeded();
  await expect(page.locator('#doc-list a', { hasText: 'research_log.md' })).toBeVisible();
  await expect(page.locator('#trace-root table')).toBeVisible();
  await shot(page, 'v3_logs_zh');
  expect(w.failed).toEqual([]); expect(clean(w.errors)).toEqual([]);
});

test('exp logs: direct experiment URL and legacy docs/report redirects', async ({ page }) => {
  await page.goto('./logs/#E12'); await ready(page);
  await expect(page.locator('section#E12')).toBeInViewport();
  await page.goto('./docs/#validation'); await page.waitForURL(/logs\/#validation$/); await ready(page);
  await expect(page.locator('#validation-root')).toBeAttached();
  await page.goto('./docs/'); await page.waitForURL(/logs\/$/);
  await page.goto('./report.html#findings'); await page.waitForURL(/logs\/#findings$/);
});

test('exp logs: mobile layout has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./logs/'); await ready(page);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
  await shot(page, 'v3_logs_mobile');
});

test('exp logs: Claude token usage header precedes the first experiment and matches docs/token_usage.json', async ({ page }) => {
  // repository copy of the aggregate (web/ in the checkout, or $MIMDT_ROOT when the suite runs from a build copy)
  const src = ['../docs/token_usage.json', `${process.env.MIMDT_ROOT ?? '/nonexistent'}/docs/token_usage.json`].find((p) => existsSync(p))
    ?? 'public/demo-data/exp_logs.json';
  const raw = JSON.parse(readFileSync(src, 'utf8')); const u = raw.token_usage ?? raw;
  const total: number = u.scopes.project.total;
  const grouped = String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  await page.goto('./logs/'); await ready(page);
  const head = page.locator('#usage');
  await expect(head).toBeVisible();
  await expect(head.locator('.u-proj')).toHaveAttribute('data-total', String(total));
  await expect(head.locator('.u-proj')).toContainText(grouped);
  if (u.scopes.release) await expect(head.locator('.u-rel')).toContainText(String(u.scopes.release.total).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  // header metadata sits above the experiment index and the first experiment, and is not an experiment entry
  expect(await page.evaluate(() => { const h = document.getElementById('usage')!, i = document.getElementById('index')!, e = document.querySelector('.lg-exp')!;
    return !!(h.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && !h.classList.contains('lg-exp'); })).toBe(true);
  await head.locator('summary').click();
  await expect(head.locator('table.u-t')).toBeVisible();
  await page.locator('#lang-switch button[data-lang="zh"]').click();
  await expect(head).toContainText('Claude Token 用量'); await expect(head.locator('.u-proj')).toContainText(grouped);
  await expect(head.locator('table.u-t')).toBeVisible();                    // breakdown stays open across the language switch
  expect(await missing(page)).toEqual([]);
});
