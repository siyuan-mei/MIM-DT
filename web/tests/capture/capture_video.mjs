// Frame-by-frame capture of the homepage hero (same assets, same camera as the interactive view) for the video fallback.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const BASE = process.env.BASE_URL, OUT = process.env.FRAME_DIR, CLIP = process.env.CLIP || 'uci_cycle_active', STEP = +(process.env.STEP || 2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
await page.goto(BASE + '?paused');
await page.waitForFunction(() => window.__mimdt?.heroReady === true, null, { timeout: 120000 });
await page.evaluate(async (id) => { await window.__mimdt.hero.setClip(id); window.__mimdt.hero.pause(); }, CLIP);
const info = await page.evaluate(() => { const h = window.__mimdt.hero; return { n: h.cur.time.length, time: h.cur.time, act: h.cur.activation, snap: h.snapshot() }; });
const vp = page.locator('.hero-vp'); let k = 0; const t0 = Date.now();
for (let i = 0; i < info.n; i += STEP) {
  await page.evaluate((i) => { const h = window.__mimdt.hero; h.setFrame(i); h.renderNow(); }, i);
  await vp.screenshot({ path: `${OUT}/f_${String(k).padStart(4, '0')}.png` }); k++;
}
const dt = info.time[1] - info.time[0], fps = Math.round(1 / (dt * STEP));
let pi = 0; if (info.act) { let m = -1; info.act.forEach((a, i) => { if (i % STEP === 0 && a > m) { m = a; pi = i / STEP; } }); } else pi = Math.floor(k / 2);
writeFileSync(`${OUT}/fps.txt`, String(fps)); writeFileSync(`${OUT}/poster_index.txt`, String(pi));
writeFileSync(`${OUT}/capture.json`, JSON.stringify({ clip: CLIP, frames: k, step: STEP, fps, poster_frame: pi, camera: info.snap.cam, viewport: [1280, 860],
  wall_s: (Date.now() - t0) / 1000, renderer: await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; }) }, null, 1));
await browser.close();
