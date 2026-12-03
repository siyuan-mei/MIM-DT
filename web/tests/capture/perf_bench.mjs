// V4 performance protocol: cold cache (fresh context per run), 5 runs per profile, same browser/machine for both builds.
// Measures: first meaningful scientific figure paint, LCP, load/click-to-first-3D frame, first-view bytes, interactive bytes,
// GLB/FEM-binary requests on the clean landing page, median/p95 frame interval during playback. Writes JSON to PERF_JSON.
import { chromium } from '@playwright/test';
import { writeFileSync, readFileSync } from 'node:fs';
const BUILDS = JSON.parse(readFileSync(process.env.BUILDS_FILE, 'utf8')); const RUNS = +(process.env.RUNS || 5); const OUT = process.env.PERF_JSON;
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const PROFILES = [
  { id: 'desktop_1440_unthrottled', w: 1440, h: 900, net: null, cpu: 1 },
  { id: 'mobile_390_10Mbps_100ms_4xCPU', w: 390, h: 844, net: { down: 10e6 / 8, up: 5e6 / 8, rtt: 100 }, cpu: 4 },
];
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); if (!b.length) return null; const i = (b.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return b[lo] + (b[hi] - b[lo]) * (i - lo); };
const browser = await chromium.launch({ args: GL });
const result = { protocol: { runs: RUNS, cache: 'cold (new browser context per run)', browser: browser.version(), profiles: PROFILES, gl: 'ANGLE SwiftShader (software WebGL, headless)' }, builds: {} };
async function session(prof) {
  const ctx = await browser.newContext({ viewport: { width: prof.w, height: prof.h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  if (prof.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: prof.net.rtt, downloadThroughput: prof.net.down, uploadThroughput: prof.net.up });
  if (prof.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
  const reqs = new Map(); let bytes = 0; const log = [];
  cdp.on('Network.requestWillBeSent', (e) => reqs.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; log.push({ url: reqs.get(e.requestId), b: e.encodedDataLength }); });
  await page.addInitScript(() => {
    window.__perf = { lcp: 0, lcpEl: '' };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__perf.lcp = e.startTime; window.__perf.lcpEl = (e.element?.tagName || '') + (e.url ? ' ' + e.url.split('/').pop() : ''); } }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  return { ctx, page, cdp, take: () => { const b = bytes; const l = log.splice(0); bytes = 0; return { bytes: b, reqs: l }; } };
}
async function frameIntervals(page, ms = 3000) {
  return page.evaluate((ms) => new Promise((res) => { const d = []; let last = performance.now(); const t0 = last;
    const f = (n) => { d.push(n - last); last = n; if (n - t0 < ms) requestAnimationFrame(f); else res(d.slice(1)); }; requestAnimationFrame(f); }), ms);
}
for (const [name, b] of Object.entries(BUILDS)) {
  result.builds[name] = { base: b.base, commit: b.commit, profiles: {} };
  for (const prof of PROFILES) {
    const runs = [];
    for (let r = 0; r < RUNS; r++) {
      const s = await session(prof); const { page } = s; const t0 = Date.now();
      await page.goto(b.base, { waitUntil: 'load', timeout: 180000 });
      let fig = null, first3d = null, click3d = null, interactiveBytes = null, frames = [];
      if (b.kind === 'v4') {
        // first scientific figure = Figure 1 matched panels decoded and painted (image elements in the initial HTML)
        fig = await page.evaluate(async () => { const im = [...document.querySelectorAll('.f1-a img, .f1-p img')]; await Promise.all(im.map((i) => i.decode().catch(() => {})));
          return new Promise((r) => requestAnimationFrame(() => r(Math.max(...im.map((i) => performance.getEntriesByName(i.currentSrc)[0]?.responseEnd ?? 0)))));
        });
        await page.waitForTimeout(2000);
      } else {
        // V3: the first meaningful scientific figure is the first rendered 3D hero frame (the CSS poster is decorative)
        await page.waitForFunction(() => window.__mimdt?.heroReady === true || window.__mimdt?.fallback, null, { timeout: 180000 });
        first3d = await page.evaluate(() => performance.now()); fig = first3d; await page.waitForTimeout(2000);
      }
      const lcp = await page.evaluate(() => window.__perf);
      const fv = s.take();
      const landing = { glb: fv.reqs.filter((x) => /\.glb(\?|$)/.test(x.url || '')).length, fem_bin: fv.reqs.filter((x) => /_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(x.url || '')).length };
      if (b.kind === 'v4') {
        const tc = Date.now(); await page.click('#f1-3d');
        await page.waitForFunction(() => window.__mimdt?.heroReady === true || window.__mimdt?.fallback, null, { timeout: 180000 });
        await page.waitForFunction(() => (window.__mimdt?.hero?.main?.frames ?? 0) > 0, null, { timeout: 60000 }).catch(() => {});
        click3d = Date.now() - tc; await page.waitForTimeout(1500); interactiveBytes = s.take().bytes;
        await page.evaluate(() => window.__mimdt.hero.play());
      }
      frames = await frameIntervals(page);
      const renderer = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; });
      runs.push({ fig_ms: fig, lcp_ms: lcp.lcp, lcp_el: lcp.lcpEl, load_to_first3d_ms: first3d, click_to_first3d_ms: click3d, first_view_bytes: fv.bytes,
                  interactive_bytes: b.kind === 'v4' ? interactiveBytes : fv.bytes, landing_requests: landing, frame_ms_median: q(frames, 0.5), frame_ms_p95: q(frames, 0.95), renderer, wall_ms: Date.now() - t0 });
      await s.ctx.close();
      console.log(name, prof.id, r, JSON.stringify(runs.at(-1)));
    }
    const med = (k) => q(runs.map((x) => x[k]).filter((x) => x != null), 0.5);
    result.builds[name].profiles[prof.id] = { runs, median: Object.fromEntries(['fig_ms', 'lcp_ms', 'load_to_first3d_ms', 'click_to_first3d_ms', 'first_view_bytes', 'interactive_bytes', 'frame_ms_median', 'frame_ms_p95'].map((k) => [k, med(k)])) };
  }
}
writeFileSync(OUT, JSON.stringify(result, null, 1)); await browser.close();
