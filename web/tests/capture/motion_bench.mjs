// Motion-preview benchmark (before = previous build, after = this build), same machine, cold cache, median of 3.
// /demo/ entry: bytes before any interaction (3 s idle), first poster/figure paint, first moving frame (preview autoplay; before: the 3D hero's
// first rendered frames), WebGL contexts, GLB/FEM requests. Homepage: bytes on entry, then time from scrolling Figure 2 into view to the first
// moving frame (before: the video starts only on click, so the click is issued on entering view), and which encodings were requested.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const BASE = process.env.BASE_URL, OUT = process.env.BENCH_OUT, TAG = process.env.BENCH_TAG;
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const b = await chromium.launch({ args: GL });
const init = () => { window.__gl = 0; const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { if (/webgl/.test(t)) window.__gl++; return g.call(this, t, ...a); };
  window.__t0 = performance.now(); window.__firstMove = null;
  const hook = () => { const v = document.querySelector('#pv-video, #f1-video'); if (!v || v.__h) return; v.__h = 1;
    const cb = (now, md) => { if (md.mediaTime > 0 && window.__firstMove === null) window.__firstMove = performance.now(); else v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback?.(cb); };
  document.addEventListener('DOMContentLoaded', hook); setInterval(hook, 50); };
async function run(profile, path) {
  const phone = profile === 'phone'; const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 } }); const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (phone) { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
  const urls = []; let bytes = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; }); p.on('request', (r) => urls.push(r.url()));
  await p.addInitScript(init); await p.goto(BASE + path, { waitUntil: 'load' });
  const r = {};
  if (path.startsWith('demo')) {
    await p.waitForTimeout(phone ? 6000 : 3000);
    r.poster_ms = await p.evaluate(() => { const e = performance.getEntriesByType('resource').find((x) => /paired_poster|hero_poster/.test(x.name)); return e ? e.responseEnd : null; });
    r.first_move_ms = await p.evaluate(() => window.__firstMove ?? (window.__mimdt?.hero?.main?.frames > 1 ? null : null));
    if (r.first_move_ms == null) { await p.waitForFunction(() => window.__mimdt?.heroReady || window.__firstMove !== null, null, { timeout: 60000 }).catch(() => {}); r.first_move_ms = await p.evaluate(() => window.__firstMove ?? (window.__mimdt?.heroReady ? performance.now() : null)); r.first_move_kind = await p.evaluate(() => window.__firstMove !== null ? 'preview video' : '3D hero ready'); }
    else r.first_move_kind = 'preview video';
    r.bytes_idle = bytes; r.webgl_contexts = await p.evaluate(() => window.__gl);
  } else {
    await p.waitForTimeout(2500); r.bytes_entry = bytes;
    const t = await p.evaluate(async () => { document.querySelector('#fig-paired .f1-vid').scrollIntoView({ block: 'center' }); const t0 = performance.now(); window.__firstMove = null;
      const v = document.querySelector('#f1-video'); v.__h = 0; await new Promise((res) => setTimeout(res, 50));
      if (!document.querySelector('#fig-paired').classList.contains('f1-motion')) document.querySelector('#f1-play').click();   // before: playback only on click
      for (let i = 0; i < 600 && window.__firstMove === null; i++) await new Promise((res) => setTimeout(res, 25));
      return window.__firstMove === null ? null : window.__firstMove - t0; });
    r.enter_view_to_first_move_ms = t;
  }
  r.glb = urls.filter((u) => /\.glb(\?|$)/.test(u)).length; r.fem = urls.filter((u) => /_vl\.bin|fem_states\.bin/.test(u)).length;
  r.encodings = [...new Set(urls.filter((u) => /paired\.(mp4|webm)/.test(u)).map((u) => u.match(/paired\.(mp4|webm)/)[1]))];
  await ctx.close(); return r;
}
const res = { tag: TAG, base: BASE, runs: {} };
for (const prof of ['desktop', 'phone']) for (const path of ['demo/', '']) {
  const k = `${prof}:${path || 'home'}`; res.runs[k] = []; for (let i = 0; i < 3; i++) res.runs[k].push(await run(prof, path));
  const med = (f) => { const v = res.runs[k].map((x) => x[f]).filter((x) => typeof x === 'number').sort((a, c) => a - c); return v.length ? v[Math.floor(v.length / 2)] : null; };
  res[k] = Object.fromEntries(Object.keys(res.runs[k][0]).map((f) => [f, typeof res.runs[k][0][f] === 'number' ? med(f) : res.runs[k][0][f]]));
  console.log(k, JSON.stringify(res[k]));
}
fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); await b.close();
