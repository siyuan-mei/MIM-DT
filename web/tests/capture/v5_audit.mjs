// V5 release audit (before/after): theme, typography, method-figure geometry, Proposal reading path, MRI pick, timings.
// Works on the V4 DOM (baseline 5a1505d) and the V5 DOM. Env: BASE_URL, SHOT_DIR, AUDIT_OUT (json), AUDIT_TAG.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const BASE = process.env.BASE_URL, OUT = process.env.SHOT_DIR, JOUT = process.env.AUDIT_OUT, TAG = process.env.AUDIT_TAG ?? 'run';
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: GL });
const R = { tag: TAG, base: BASE, when: new Date().toISOString(), surfaces: [], live_switch: [], mri: null, timing: {}, prose: {} };
const ROUTES = [['home', ''], ['demo', 'demo/?clip=uci_cycle_active&frame=42'], ['proposal', 'proposal/'], ['logs', 'logs/']];

async function ctxFor({ w, h, lang, scheme, nogl = false }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: scheme, locale: lang === 'zh' ? 'zh-CN' : 'en-US' });
  if (nogl) await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  await ctx.addInitScript((l) => { try { localStorage.setItem('mimdt.lang', l); } catch {} }, lang);
  return ctx;
}
async function settle(page, path) {
  if (path.startsWith('demo')) await page.waitForFunction(() => window.__mimdt?.heroReady === true || window.__mimdt?.fallback, null, { timeout: 120000 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready); await page.waitForTimeout(700);
}
// measurements that work on both DOM versions
const MEASURE = () => {
  const cs = (e) => (e ? getComputedStyle(e) : null);
  const px = (e, p) => (e ? parseFloat(getComputedStyle(e)[p]) : null);
  const scr = (t) => { const m = t.getScreenCTM?.(); return m ? parseFloat(getComputedStyle(t).fontSize) * Math.hypot(m.c, m.d) : parseFloat(getComputedStyle(t).fontSize); };
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const out = { body_bg: cs(document.body).backgroundColor, body_fg: cs(document.body).color, body_font_px: px(document.body, 'fontSize'), font_family: cs(document.body).fontFamily,
    topbar_bg: cs(document.querySelector('.topbar'))?.backgroundColor, nav_font_px: px(document.querySelector('.pn'), 'fontSize'), lang_btn_bg: cs(document.querySelector('.lang-btn[aria-pressed="true"]'))?.backgroundColor,
    vp_bg: cs(document.querySelector('.hero-vp'))?.backgroundColor ?? null, clear: window.__mimdt?.hero?.clearColors?.() ?? null };
  // method figure: V4 = svg.mfig text; V5 = [data-mf] nodes with HTML text
  const v4 = [...document.querySelectorAll('svg.mfig text.m-l, svg.mfig text.m-t')].filter(vis);
  const v5lab = [...document.querySelectorAll('[data-mf-label]')].filter(vis);
  const labs = v5lab.length ? v5lab : v4;
  out.method = { version: v5lab.length ? 'v5' : (v4.length ? 'v4' : 'none'), n_labels: labs.length, min_label_px: labs.length ? Math.min(...labs.map(scr)) : null,
    min_title_px: (() => { const t = [...document.querySelectorAll('[data-mf-title], svg.mfig text.m-t, svg.mfig text.m-lane-t')].filter(vis); return t.length ? Math.min(...t.map(scr)) : null; })() };
  // containment: V4 = text bbox vs its node rect; V5 = text element rect vs node rect
  let over = []; const tol = 1.0;
  if (out.method.version === 'v4') {
    document.querySelectorAll('svg.mfig g.m-n').forEach((g) => { if (!vis(g)) return; const rr = g.querySelector('rect').getBoundingClientRect();
      g.querySelectorAll('text').forEach((t) => { const b = t.getBoundingClientRect(); const d = Math.max(rr.left - b.left, b.right - rr.right, rr.top - b.top, b.bottom - rr.bottom); if (d > tol) over.push({ node: g.dataset.node, text: t.textContent.slice(0, 30), px: +d.toFixed(1) }); }); });
  } else if (out.method.version === 'v5') {
    document.querySelectorAll('[data-mf]').forEach((n) => { if (!vis(n)) return; const rr = n.getBoundingClientRect();
      n.querySelectorAll('[data-mf-label],[data-mf-title],img,svg').forEach((t) => { const b = t.getBoundingClientRect(); if (!b.width) return; const d = Math.max(rr.left - b.left, b.right - rr.right, rr.top - b.top, b.bottom - rr.bottom); if (d > tol) over.push({ node: n.dataset.mf, text: (t.textContent || t.tagName).slice(0, 30), px: +d.toFixed(1) }); }); });
  }
  out.method.overflow = over;
  const main = document.querySelector('main');
  out.h2 = main ? main.querySelectorAll('h2').length : null;
  out.main_chars = main ? main.innerText.replace(/\s/g, '').length : null;
  out.blob_links = main ? [...main.querySelectorAll('a[href*="/blob/"]')].length : null;
  out.doc_overflow_x = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  out.missing_i18n = [...(window.__mimdtMissingI18n ?? [])];
  return out;
};
const VISIBLE_PROSE = () => {   // text of main inside the first viewport (excluding nav), CJK chars and latin words
  const H = innerHeight; const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT); let s = '';
  while (w.nextNode()) { const n = w.currentNode; const p = n.parentElement; if (!p || p.closest('nav, script, style, [hidden], .sr-only')) continue; const r = p.getBoundingClientRect(); if (r.bottom > 0 && r.top < H && r.width > 0) s += n.textContent + ' '; }
  return { cjk: (s.match(/[一-鿿]/g) ?? []).length, words: (s.match(/[A-Za-z]{2,}/g) ?? []).length };
};

// 1) surfaces: route x lang x scheme x width
for (const [name, path] of ROUTES) for (const lang of ['zh', 'en']) for (const scheme of ['light', 'dark']) for (const w of [390, 768, 1440]) {
  if (lang === 'en' && w === 768) continue;
  const h = w === 390 ? 844 : w === 768 ? 1024 : 900;
  const ctx = await ctxFor({ w, h, lang, scheme, nogl: name === 'demo' && w === 390 });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE + path, { waitUntil: 'networkidle' }); await settle(page, path);
  const m = await page.evaluate(MEASURE); const prose = await page.evaluate(VISIBLE_PROSE);
  if (name === 'home' || name === 'proposal') {       // method figure measured where it is (scroll to it)
    const sel = (await page.$('#method')) ? '#method' : (await page.$('#fig2') ? '#fig2' : (await page.$('#arch') ? '#arch' : null));
    if (sel) { await page.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(500); m.method = (await page.evaluate(MEASURE)).method; m.method.where = sel;
      if (lang === 'zh' && (w !== 768 || name === 'home')) await page.locator(sel).first().screenshot({ path: `${OUT}/${TAG}_${name}_method_${lang}_${scheme}_${w}.png` }).catch(() => {}); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200); }
  }
  if (lang === 'zh' || w === 1440) await page.screenshot({ path: `${OUT}/${TAG}_${name}_${lang}_${scheme}_${w}_first.png` });
  R.surfaces.push({ route: name, lang, scheme, w, ...m, prose_first_view: prose, errors: errs });
  console.log(name, lang, scheme, w, 'bg', m.body_bg, 'bar', m.topbar_bg, 'nav', m.nav_font_px, 'mlab', m.method?.min_label_px?.toFixed?.(1), 'over', m.method?.overflow?.length, 'err', errs.length);
  await ctx.close();
}
// 2) live OS switch on an already-open page (zh): light -> dark -> light
for (const [name, path] of ROUTES) {
  const ctx = await ctxFor({ w: 1440, h: 900, lang: 'zh', scheme: 'light', nogl: name === 'demo' });
  const page = await ctx.newPage(); await page.goto(BASE + (name === 'demo' ? path + '&nowebgl' : path), { waitUntil: 'networkidle' }); await settle(page, path);
  const seq = [];
  for (const s of ['light', 'dark', 'light']) { await page.emulateMedia({ colorScheme: s }); await page.waitForTimeout(400); seq.push({ scheme: s, ...(await page.evaluate(() => ({ body: getComputedStyle(document.body).backgroundColor, bar: getComputedStyle(document.querySelector('.topbar')).backgroundColor, clear: window.__mimdt?.hero?.clearColors?.() ?? null }))) }); }
  R.live_switch.push({ route: name, seq }); console.log('live', name, JSON.stringify(seq));
  await ctx.close();
}
// 2b) live switch on the WebGL demo (main/inset clear colours, state kept)
{
  const ctx = await ctxFor({ w: 1440, h: 900, lang: 'zh', scheme: 'light' }); const page = await ctx.newPage();
  await page.goto(BASE + 'demo/?clip=uci_cycle_active&frame=42', { waitUntil: 'networkidle' }); await settle(page, 'demo');
  const snap = () => page.evaluate(() => ({ snap: window.__mimdt?.hero?.snapshot?.() ?? null, clear: window.__mimdt?.hero?.clearColors?.() ?? null }));
  const seq = [];
  for (const s of ['light', 'dark', 'light']) { await page.emulateMedia({ colorScheme: s }); await page.waitForTimeout(600); seq.push({ scheme: s, ...(await snap()) }); if (s === 'dark') await page.screenshot({ path: `${OUT}/${TAG}_demo_webgl_live_dark.png` }); }
  R.live_switch.push({ route: 'demo_webgl', seq }); console.log('live demo_webgl', JSON.stringify(seq).slice(0, 400)); await ctx.close();
}
// 3) MRI pick: axial slice 8, intrinsic pixel (116,104) in each overlay mode, then language round trip
{
  const ctx = await ctxFor({ w: 1440, h: 900, lang: 'zh', scheme: 'light' }); const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' }); await page.locator('#q1').scrollIntoViewIfNeeded(); await page.waitForFunction(() => !!document.querySelector('#q1-t tbody tr'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  const clickPx = async (x, y) => { const pt = await page.evaluate(([x, y]) => { const im = document.querySelector('#mri-img') ?? document.querySelector('#mri-pick'); const r = im.getBoundingClientRect();
      const W = im.naturalWidth || 176, H = im.naturalHeight || 182; const s = Math.min(r.width / W, r.height / H); const ox = r.left + (r.width - W * s) / 2, oy = r.top + (r.height - H * s) / 2;
      return [ox + (x + 0.5) * s, oy + (y + 0.5) * s]; }, [x, y]); await page.mouse.click(pt[0], pt[1]); await page.waitForTimeout(600); return (await page.locator('#mri-info').innerText()).trim(); };
  const mode = async (m) => { await page.locator(`#mri-mode button[data-m="${m}"]`).click(); await page.waitForTimeout(400); };
  const res = {};
  await mode('pred'); res.pred_zh = await clickPx(116, 104);
  await mode('ref'); res.ref_zh = await clickPx(116, 104);
  await mode('err'); res.err_zh = await clickPx(116, 104);
  await page.locator('#lang-switch button[data-lang="en"]').click(); await page.waitForTimeout(400); res.err_after_en = (await page.locator('#mri-info').innerText()).trim();
  await page.locator('#lang-switch button[data-lang="zh"]').click(); await page.waitForTimeout(400); res.err_after_zh = (await page.locator('#mri-info').innerText()).trim();
  await mode('ref'); res.bg_ref_zh = await clickPx(3, 3);
  await page.locator('#q1').screenshot({ path: `${OUT}/${TAG}_mri_pick_zh.png` });
  R.mri = res; console.log('mri', JSON.stringify(res)); await ctx.close();
}
// 4) timings: first useful figure + landing payload (desktop and throttled phone), cold, median of 3
async function timing(profile) {
  const runs = [];
  for (let k = 0; k < 3; k++) {
    const phone = profile === 'phone';
    const ctx = await ctxFor({ w: phone ? 390 : 1440, h: phone ? 844 : 900, lang: 'zh', scheme: 'light' }); const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (phone) { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    const urls = []; page.on('request', (r) => urls.push(r.url()));
    await page.addInitScript(() => {
      window.__fig = null; const t0 = performance.now();
      const ok = () => { const m = document.querySelector('#method [data-mf]') ? document.querySelector('#method') : null;   // V5: method figure first
        const f = m ?? document.querySelector('#fig1 .f1-a img');                                                          // V4: paired image first
        if (!f) return false; const r = f.getBoundingClientRect(); if (r.height < 40 || r.top > innerHeight) return false;
        const imgs = [...(f.tagName === 'IMG' ? [f] : f.querySelectorAll('img'))].filter((i) => i.getBoundingClientRect().top < innerHeight);
        return imgs.every((i) => i.complete && i.naturalWidth > 0); };
      const tick = () => { if (window.__fig === null && ok()) window.__fig = performance.now() - t0; if (window.__fig === null) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    });
    await page.goto(BASE, { waitUntil: 'load' }); await page.waitForFunction(() => window.__fig !== null, null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const t = await page.evaluate(() => ({ fig: window.__fig, lcp: null, bytes: performance.getEntriesByType('resource').reduce((s, e) => s + (e.transferSize || e.encodedBodySize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.transferSize ?? 0) }));
    t.glb = urls.filter((u) => /\.glb(\?|$)/.test(u)).length; t.fem = urls.filter((u) => /_vl\.bin|fem_states\.bin|geometric_.*\.bin/.test(u)).length;
    runs.push(t); await ctx.close();
  }
  const med = (k) => { const v = runs.map((r) => r[k]).filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  return { runs, first_figure_ms: med('fig'), bytes: med('bytes'), glb: Math.max(...runs.map((r) => r.glb)), fem: Math.max(...runs.map((r) => r.fem)) };
}
R.timing.desktop = await timing('desktop'); R.timing.phone = await timing('phone'); console.log('timing', JSON.stringify({ d: R.timing.desktop.first_figure_ms, p: R.timing.phone.first_figure_ms, pb: R.timing.phone.bytes }));
fs.writeFileSync(JOUT, JSON.stringify(R, null, 1));
await browser.close();
