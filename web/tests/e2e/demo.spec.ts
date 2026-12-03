import { test, expect } from '@playwright/test';
const SHOTS = process.env.SHOT_DIR;

test('MIM-DT demo: loads, anatomy renders, controls and playback work, no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  await page.goto('./');
  await expect(page.locator('h1')).toContainText('MIM-DT');
  // anatomy explorer: GLB loaded and status reports triangles
  await expect(page.locator('#anatomy .status-line')).toContainText('triangles', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01_overview.png`, fullPage: false });
  await page.locator('#anatomy').scrollIntoViewIfNeeded();
  if (SHOTS) await page.locator('#anatomy').screenshot({ path: `${SHOTS}/02_anatomy_explorer.png` });
  // visibility controls: toggle bones off/on
  const bone = page.locator('#anatomy label.tissue-bone input');
  await bone.uncheck(); await bone.check();
  // structure selection via list
  await page.locator('#anatomy .struct-list a', { hasText: 'Vastus lateralis' }).first().click();
  await expect(page.locator('#anatomy .info-panel h4')).toContainText('Vastus lateralis');
  // predicted representation (lazy GLB)
  await page.locator('#anatomy select').first().selectOption('predicted');
  await expect(page.locator('#anatomy .status-line')).toContainText('Predicted anatomy loaded', { timeout: 60_000 });
  if (SHOTS) await page.locator('#anatomy').screenshot({ path: `${SHOTS}/03_predicted_anatomy.png` });
  await page.locator('#anatomy select').first().selectOption('reference');
  // MRI inspector
  await page.locator('#mri').scrollIntoViewIfNeeded();
  await expect(page.locator('#mri .mri-info')).toContainText('slice', { timeout: 30_000 });
  if (SHOTS) await page.locator('#mri').screenshot({ path: `${SHOTS}/04_mri_inspector.png` });
  // motion: animate + scrub timeline
  await page.locator('#motion').scrollIntoViewIfNeeded();
  await expect(page.locator('#motion .chart-box').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('#motion button.primary').click();
  const scrub = page.locator('#motion .timeline input');
  await scrub.fill('500'); await scrub.dispatchEvent('input');
  await expect(page.locator('#motion .readout')).toContainText('knee flexion');
  await page.locator('#anatomy').scrollIntoViewIfNeeded(); await page.waitForTimeout(800);
  if (SHOTS) await page.locator('#anatomy').screenshot({ path: `${SHOTS}/05_motion_pose.png` });
  await page.locator('#motion').scrollIntoViewIfNeeded();
  await page.locator('#motion select').first().selectOption({ index: 1 });
  await expect(page.locator('#motion .notice')).toContainText('cross subject', { timeout: 30_000 });
  await scrub.fill('300'); await scrub.dispatchEvent('input');
  if (SHOTS) await page.locator('#motion').screenshot({ path: `${SHOTS}/06_motion_emg.png` });
  // deformation lab (lazy)
  await page.locator('#deformation').scrollIntoViewIfNeeded();
  await expect(page.locator('#deformation .info-panel table')).toBeVisible({ timeout: 60_000 });
  const knee = page.locator('#deformation input[aria-label="Knee flexion state"]');
  await knee.fill('20'); await knee.dispatchEvent('input'); await page.waitForTimeout(500);
  if (SHOTS) await page.locator('#deformation').screenshot({ path: `${SHOTS}/07_deformation_geometric.png` });
  const femTab = page.locator('#deformation button', { hasText: 'Model B' });
  if (await femTab.isEnabled()) {
    await femTab.click(); await knee.fill('0'); await knee.dispatchEvent('input');
    const act = page.locator('#deformation input[aria-label="Activation state"]');
    await act.fill('6'); await act.dispatchEvent('input'); await page.waitForTimeout(500);
    if (SHOTS) await page.locator('#deformation').screenshot({ path: `${SHOTS}/08_deformation_fem.png` });
  }
  await page.locator('#validation').scrollIntoViewIfNeeded();
  if (SHOTS) await page.locator('#validation').screenshot({ path: `${SHOTS}/09_validation.png` });
  // narrow screen layout
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#overview').scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10_mobile.png` });
  const perf = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a: number, r: any) => a + (r.transferSize || r.encodedBodySize || 0), 0));
  console.log(`TRANSFERRED_BYTES ${perf}`);
  expect(failed, 'failed requests').toEqual([]);
  expect(errors.filter((e) => !/WebGL|GPU stall|swiftshader/i.test(e)), 'console errors').toEqual([]);
});
