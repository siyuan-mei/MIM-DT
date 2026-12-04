// Final-homepage audit (before = previous build, after = this build): section screenshots at 1440x900, 1280x800, 390x844 in EN and ZH,
// full page, the opened viewer; cold performance (5 runs): first scientific figure paint, LCP, initial bytes, Figure-1 media bytes,
// click-to-first-3D-frame, viewer frame time, WebGL contexts, layout stability of the second figure on interaction.
// Env: BASE_URL, SHOT_DIR, AUDIT_OUT, AUDIT_TAG.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const BASE = process.env.BASE_URL, OUT = process.env.SHOT_DIR, JOUT = process.env.AUDIT_OUT, TAG = process.env.AUDIT_TAG ?? 'run';
fs.mkdirSync(OUT, { recursive: true });
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const b = await chromium.launch({ args: GL });
const R = { tag: TAG, base: BASE, when: new Date().toISOString(), shots: [], perf: {}, stability: null };
const SECTIONS = ['figure1', 'figure2', 'figure3', 'results', 'pm', 'method', 'paired', 'q1', 'q2', 'q3', 'q4'];   // after ids first, V5 ids as fallback
async function page(w, h, lang, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  await ctx.addInitScript((l) => { try { localStorage.setItem('mimdt.lang', l); } catch {} }, lang); return { ctx, p: await ctx.newPage() };
}
for (const [w, h] of [[1440, 900], [1280, 800], [390, 844]]) for (const lang of ['en', 'zh']) {
  const { ctx, p } = await page(w, h, lang); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(BASE, { waitUntil: 'networkidle' }); await p.waitForFunction(() => window.__mimdt?.ready, null, { timeout: 60000 }).catch(() => {});
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(800);
  const tag = `${TAG}_${lang}_${w}`; await p.screenshot({ path: `${OUT}/${tag}_first.png` });
  const present = await p.evaluate((ids) => ids.filter((i) => document.getElementById(i)), SECTIONS);
  for (const id of present) { await p.locator('#' + id).scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await p.locator('#' + id).screenshot({ path: `${OUT}/${tag}_${id}.png` }).catch(() => {}); }
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  if (w !== 1280) await p.screenshot({ path: `${OUT}/${tag}_full.png`, fullPage: true });
  R.shots.push({ w, lang, sections: present, errors: errs, overflowX: await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) });
  await ctx.close();
}
{ const { ctx, p } = await page(1440, 900, 'en'); await p.goto(BASE + 'demo/?clip=uci_cycle_active&frame=42', { waitUntil: 'networkidle' });
  await p.waitForFunction(() => window.__mimdt?.heroReady || window.__mimdt?.fallback, null, { timeout: 90000 }).catch(() => {}); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/${TAG}_viewer_open.png` }); await ctx.close(); }
// performance, 5 cold runs per profile
async function perf(profile) {
  const runs = [];
  for (let k = 0; k < 5; k++) {
    const phone = profile === 'phone'; const { ctx, p } = await page(phone ? 390 : 1440, phone ? 844 : 900, 'en');
    const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (phone) { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    let bytes = 0, mediaBytes = 0; const urls = [];
    cdp.on('Network.responseReceived', (e) => { urls.push({ id: e.requestId, url: e.response.url }); });
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; const u = urls.find((x) => x.id === e.requestId)?.url ?? ''; if (/media\/figure1\/|figure1\/paired\./.test(u)) mediaBytes += e.encodedDataLength; });
    await p.addInitScript(() => {
      window.__gl = 0; const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { if (/webgl/.test(t)) window.__gl++; return g.call(this, t, ...a); };
      window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      window.__fig = null; const t0 = performance.now();
      const ok = () => { const f = document.querySelector('#figure1 .f1g-media img, #figure1 .f1g-media video, #method [data-mf], #fig-paired .f1-a img'); if (!f) return false;
        const r = f.getBoundingClientRect(); if (r.height < 40 || r.top > innerHeight) return false;
        const im = f.tagName === 'IMG' ? f : f.tagName === 'VIDEO' ? null : null; if (im && !(im.complete && im.naturalWidth)) return false;
        if (f.tagName === 'VIDEO') { const poster = f.getAttribute('poster'); if (!poster) return true; } return true; };
      const tick = () => { if (window.__fig === null && ok()) window.__fig = performance.now() - t0; if (window.__fig === null) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    });
    await p.goto(BASE, { waitUntil: 'load' }); await p.waitForFunction(() => window.__fig !== null, null, { timeout: 60000 }).catch(() => {}); await p.waitForTimeout(phone ? 5000 : 3000);
    const m = await p.evaluate(() => ({ fig: window.__fig, lcp: window.__lcp, gl: window.__gl }));
    runs.push({ ...m, bytes, figure1_media_bytes: mediaBytes, glb: urls.filter((x) => /\.glb(\?|$)/.test(x.url)).length, fem: urls.filter((x) => /_vl\.bin|fem_states\.bin/.test(x.url)).length });
    await ctx.close();
  }
  const med = (f) => { const v = runs.map((r) => r[f]).filter((x) => typeof x === 'number').sort((a, c) => a - c); return v.length ? v[Math.floor(v.length / 2)] : null; };
  return { runs, median: Object.fromEntries(Object.keys(runs[0]).map((f) => [f, med(f)])) };
}
R.perf.desktop = await perf('desktop'); R.perf.phone = await perf('phone');
// click-to-first-3D-frame and viewer frame time (desktop)
{ const v = [];
  for (let k = 0; k < 5; k++) { const { ctx, p } = await page(1440, 900, 'en'); await p.goto(BASE + 'demo/', { waitUntil: 'networkidle' });
    const btn = (await p.$('#pv-3d')) ? '#pv-3d' : null; const t0 = Date.now();
    if (btn) await p.click(btn); else await p.goto(BASE + 'demo/?clip=uci_cycle_active&frame=42');
    await p.waitForFunction(() => window.__mimdt?.hero?.main?.frames > 0 || window.__mimdt?.fallback, null, { timeout: 90000 }).catch(() => {});
    const ms = Date.now() - t0; await p.evaluate(() => { try { window.__mimdt?.hero?.play?.(); } catch {} }); await p.waitForTimeout(2000);
    const ft = await p.evaluate(() => { const f = window.__mimdt?.hero?.main?.frameTimes ?? []; const s = [...f].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length * 0.95)] : null; });
    v.push({ click_to_3d_ms: ms, frame_p95_ms: ft, gl: await p.evaluate(() => document.querySelectorAll('canvas').length) }); await ctx.close(); }
  const med = (f) => { const s = v.map((r) => r[f]).filter((x) => typeof x === 'number').sort((a, c) => a - c); return s.length ? s[Math.floor(s.length / 2)] : null; };
  R.perf.viewer = { runs: v, median: { click_to_3d_ms: med('click_to_3d_ms'), frame_p95_ms: med('frame_p95_ms') } }; }
// layout stability: the second figure and the next section must not move when the reader interacts with the figure
{ const { ctx, p } = await page(1440, 900, 'en'); await p.goto(BASE, { waitUntil: 'networkidle' }); await p.waitForFunction(() => window.__mimdt?.ready, null, { timeout: 60000 }).catch(() => {});
  const sel = (await p.$('#figure2')) ? ['#figure2', '#figure2 .f2-media', '#figure3'] : ['#paired', '#fig-paired .f1-grid', '#q1'];
  await p.locator(sel[0]).scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  const rects = () => p.evaluate((s) => s.map((x) => { const e = document.querySelector(x); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height].map((v) => +v.toFixed(1)); }), sel);
  const before = await rects();
  const clicks = (await p.$('#figure2')) ? ['#figure2 [data-t="1"]', '#figure2 [data-t="3"]', '#figure2 .f2-snap[data-t="2"]'] : ['#f1-peak', '#f1-play', '#f1-peak'];
  const after = []; for (const c of clicks) { await p.locator(c).first().click().catch(() => {}); await p.waitForTimeout(500); after.push(await rects()); }
  const maxShift = Math.max(...after.flatMap((a) => a.flatMap((r, i) => r && before[i] ? r.map((v, j) => Math.abs(v - before[i][j])) : [0])));
  R.stability = { selectors: sel, clicks, before, after, max_shift_px: maxShift }; await ctx.close(); }
fs.writeFileSync(JOUT, JSON.stringify(R, null, 1));
console.log('perf desktop', JSON.stringify(R.perf.desktop.median), 'phone', JSON.stringify(R.perf.phone.median), 'viewer', JSON.stringify(R.perf.viewer.median), 'stability', R.stability.max_shift_px);
await b.close();
