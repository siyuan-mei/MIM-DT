// V5 homepage: title and resources → Figure 1 (method graph, static markup injected at build, hydrated here) → Figure 2 (paired
// activation-on/off render, static in the initial HTML, paired video on request) → Q1–Q4 (topic frames) → project management →
// glossary. No WebGL, no GLB and no FEM binary on this page: the interactive 3D is a separate destination (demo/).
import './site.css';
import './home.css';
import './paired_preview.css';
import { initI18n, mountSwitch, onLang, onBeforeLang, t, setLang, getLang, registerDict, anatName } from './i18n';
import { en as hmEn, zh as hmZh } from './locales/home';
import { el, fmt, getJSON } from './data';
import { LEGACY } from './home.legacy';
import { mountMethodFigure, methodData } from './method_fig';
import { PairedPreview, metaFromFigure1, PairState } from './paired_preview';
import './method_fig.css';
import { en as ppEn, zh as ppZh } from './locales/proposal';
import { gantt, budget } from './planning_view';

registerDict(ppEn, ppZh); registerDict(hmEn, hmZh);
const $ = (id: string) => document.getElementById(id)!;
const hooks: any = { setLang, getLang }; (window as any).__mimdt = hooks;
let F1: any = null; let EV: any = null; let FACTS: any = {}; let build: any = null; let PLAN: any = null; let MRI: any = null; let ANAT: any = null; let SIG: any = null;

function legacy() {
  const g = LEGACY[location.hash]; if (!g) return;
  if (g.startsWith('#')) { history.replaceState(null, '', g); document.querySelector(g)?.scrollIntoView(); } else location.replace(g);
}
legacy(); window.addEventListener('hashchange', legacy);

const svgNS = 'http://www.w3.org/2000/svg';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** numbers in the figure text come from figure1.json (one derived result, scripts/22 + 23) */
function f1Params() {
  const s = F1; return {
    t: fmt(s.time_s, 2), knee: fmt(s.knee_deg, 1), a: fmt(s.activation, 2), rms: fmt(s.rigid_aligned_rms_mm, 1),
    med: fmt(median(s.trace.rms_mm), 1), dmed: fmt(s.native_diff_mm.median, 1), dmax: fmt(s.native_diff_mm.max, 1),
    csa_on: fmt(s.section.csa_cm2.active, 1), csa_off: fmt(s.section.csa_cm2.passive, 1),
    th_on: fmt(s.section.thickness_mm.active, 1), th_off: fmt(s.section.thickness_mm.passive, 1), dmaxr: s.diff_map.range_mm[1],
  };
}
function median(a: number[]) { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; }

function f1Text() {
  if (!F1) return;
  const p = f1Params();
  document.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => { e.innerHTML = t(e.dataset.k!, p); });
  $('f1-cap-body').textContent = t('f1.cap', p);
  document.querySelectorAll<HTMLImageElement>('img[data-i18n-alt]').forEach((e) => { e.alt = t(e.dataset.i18nAlt!, p); });
  const stops = (F1.diff_map.stops as [number, string][]).map(([o, c]) => `${c} ${o * 100}%`).join(',');
  (document.querySelector('.f1-cb') as HTMLElement).style.background = `linear-gradient(90deg,${stops})`;
  const [w, h] = F1.camera.image_px; const pos = (sel: string, px: number[], W = w, H = h) => { const m = document.querySelector(sel) as HTMLElement; m.style.left = `${(px[0] / W) * 100}%`; m.style.top = `${(px[1] / H) * 100}%`; };
  pos('.f1-sec-m', F1.landmarks_px.section);
  pos('.f1-knee', F1.locator.knee_px, F1.locator.image_px[0], F1.locator.image_px[1]);
  // scale bars: exact width from the orthographic mm/px of each render (true magnification at any display size)
  document.querySelectorAll<HTMLElement>('.f1-sb').forEach((b) => {
    const loc = b.classList.contains('f1-sb-l'); const mmpx = loc ? F1.locator.mm_per_px : F1.camera.mm_per_px; const W = loc ? F1.locator.image_px[0] : F1.camera.image_px[0];
    b.style.width = `${((+b.dataset.mm! / mmpx) / W) * 100}%`;
  });
  sectionSvg(); traceSvg();
}

/** (e) both VL contours (and femur / VI for reference) at the declared plane, true scale with a 10 mm bar */
function sectionSvg() {
  const S = F1.section; const C = S.contours_mm as Record<string, number[][][]>;
  const all = [...C.active, ...C.passive, ...C.femur, ...C.vi].flat();
  const xs = all.map((p) => p[0]), zs = all.map((p) => p[1]);
  const x0 = Math.min(...xs) - 4, x1 = Math.max(...xs) + 4, z0 = Math.min(...zs) - 4, z1 = Math.max(...zs) + 4;
  // view from distal (looking proximally): lateral (+z) to the right, anterior (+x) up
  const W = z1 - z0, H = x1 - x0; const path = (L: number[][]) => 'M' + L.map((p) => `${(p[1] - z0).toFixed(2)},${(x1 - p[0]).toFixed(2)}`).join('L') + 'Z';
  const g = (k: string, cls: string) => C[k].map((L) => `<path class="${cls}" d="${path(L)}"/>`).join('');
  const bar = `<path class="sec-bar" d="M${W - 14},${H - 3} h10"/><text class="sec-tx" style="font-size:${(Math.max(W, H) * 0.045).toFixed(2)}px" x="${W - 9}" y="${H - 5}" text-anchor="middle">10 mm</text>`;
  const fs = (Math.max(W, H) * 0.05).toFixed(2);   // label size relative to the drawing (mm units), legible at panel width
  const lab = `<text class="sec-tx" style="font-size:${fs}px" x="1.5" y="${+fs + 1}">${esc(t('f1.sec.ant'))}</text><text class="sec-tx" style="font-size:${fs}px" x="${W - 1.5}" y="${H / 2}" text-anchor="end">${esc(t('f1.sec.lat'))}</text>`;
  $('f1-sec-svg').innerHTML = `<svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="${esc(t('f1.sec.aria', f1Params()))}" xmlns="${svgNS}">` +
    g('femur', 'sec-bone') + g('vi', 'sec-vi') + g('passive', 'sec-off') + g('active', 'sec-on') + bar + lab + '</svg>';
}

/** (f) knee angle, activation proxy and rigid-aligned RMS over the cycle; marker at the shown frame */
function traceSvg() {
  const T = F1.trace; const n = T.time_s.length; const W = 300, H = 120, l = 30, r = 30, tp = 8, rows = 3, rh = (H - tp - 14) / rows;
  const x = (i: number) => l + (i / (n - 1)) * (W - l - r);
  const line = (v: number[], lo: number, hi: number, row: number, cls: string) => `<polyline class="${cls}" points="${v.map((y, i) => `${x(i).toFixed(1)},${(tp + row * rh + rh - 3 - ((y - lo) / (hi - lo)) * (rh - 8)).toFixed(1)}`).join(' ')}"/>`;
  const kmin = Math.min(...T.knee_deg), kmax = Math.max(...T.knee_deg), rmax = Math.max(...T.rms_mm);
  const lab = (row: number, s: string, hi: string, lo: string) => `<text class="tr-l" x="2" y="${tp + row * rh + 9}">${esc(s)}</text><text class="tr-v" x="${W - 2}" y="${tp + row * rh + 9}" text-anchor="end">${hi}</text><text class="tr-v" x="${W - 2}" y="${tp + row * rh + rh - 3}" text-anchor="end">${lo}</text>`;
  const k = F1.frame;
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('f1.tr.aria', f1Params()))}" xmlns="${svgNS}">` +
    line(T.knee_deg, kmin, kmax, 0, 'tr-q') + line(T.activation, 0, 1, 1, 'tr-a') + line(T.rms_mm, 0, rmax, 2, 'tr-r') +
    lab(0, t('f1.tr.q'), `${fmt(kmax, 0)}°`, `${fmt(kmin, 0)}°`) + lab(1, t('f1.tr.a'), '1', '0') + lab(2, t('f1.tr.r'), `${fmt(rmax, 1)} mm`, '0') +
    `<line class="tr-m" x1="${x(k)}" x2="${x(k)}" y1="${tp}" y2="${H - 14}"/>` +
    `<line class="tr-cur" id="tr-cur" x1="${x(k)}" x2="${x(k)}" y1="${tp}" y2="${H - 14}"/>` +
    `<text class="tr-v" x="${l}" y="${H - 2}">0 s</text><text class="tr-v" x="${W - r}" y="${H - 2}" text-anchor="end">${fmt(T.time_s[n - 1], 2)} s</text>` +
    `<text class="tr-v tr-mk" x="${x(k)}" y="${H - 2}" text-anchor="middle">${fmt(T.time_s[k], 2)} s</text></svg>`;
  $('f1-tr-svg').innerHTML = svg; traceX = x;
  if (pair) setCursor(pair.displayedFrame());
}
let traceX: ((i: number) => number) | null = null;

// ---------------------------------------------------------------- Figure 2 motion: one shared paired movie (paired_preview.ts)
let pair: PairedPreview | null = null; let peakMode = false;
function setCursor(k: number) {
  const c = document.getElementById('tr-cur'); if (c && traceX) { const x = String(traceX(k)); c.setAttribute('x1', x); c.setAttribute('x2', x); }
  if (!pair || !F1) return; const m = pair.meta;
  $('f1-vread').textContent = t('p2.read', { t: fmt(m.time[k], 2), k, n: m.frames - 1, q: fmt(m.knee[k], 1), a: fmt(m.act[k], 2) }) + (m.excluded.includes(k) ? t('p2.qc') : '');
  ($('f1-3d') as HTMLAnchorElement).href = `demo/?clip=uci_cycle_active&frame=${k}&paused=1`;    // hand-over: the frame on screen, still
  hooks.pair = { state: pair.state, frame: k, userPaused: pair.userPaused, peakMode };
}
function pairButtons(s: PairState = pair?.state ?? 'poster') {
  const b = $('f1-play') as HTMLButtonElement; const playing = s === 'playing' || s === 'loading';
  b.disabled = s === 'failed'; b.textContent = s === 'failed' ? t('p2.fail') : t(playing ? 'p2.pause' : 'p2.play'); b.setAttribute('aria-pressed', String(playing));
  const pk = $('f1-peak'); pk.textContent = t(peakMode ? 'p2.back' : 'p2.peakbtn'); pk.setAttribute('aria-pressed', String(peakMode));
}
function pairCtl() {
  if (!F1?.video || pair) return;
  const fig = $('fig-paired'); const v = $('f1-video') as HTMLVideoElement;
  pair = new PairedPreview(v, metaFromFigure1(F1, EV), { frame: setCursor, state: (st) => { pairButtons(st); if (pair) hooks.pair = { ...hooks.pair, state: st }; } });
  (window as any).__mimdt.pairObj = pair;
  pair.observe(fig.querySelector('.f1-vid')!);
  $('f1-play').onclick = () => { if (!pair) return; if (peakMode) togglePeak(); if (pair.state === 'playing' || pair.state === 'loading') pair.pause(true); else pair.play(true); };
  $('f1-peak').onclick = togglePeak;
  $('f1-3d').addEventListener('click', () => pair?.pause(true));
  setCursor(pair.displayedFrame()); pairButtons();
}
/** peak-frame mode: the exact static comparison (b, c) at the selected frame; the movie pauses and is cued to the same frame */
function togglePeak() {
  if (!pair) return; peakMode = !peakMode; $('fig-paired').classList.toggle('f1-motion', !peakMode);
  if (peakMode) { pair.pause(true); pair.seekFrame(pair.meta.peak); setCursor(pair.meta.peak); }
  pairButtons(); hooks.pair = { ...hooks.pair, peakMode };
}

function method() { mountMethodFigure($('method'), getLang(), methodData(F1, FACTS, EV), { variant: 'public', root: './' }); }

function evidence() {
  if (!EV) return; const L = getLang() === 'zh' ? 1 : 0;
  const head = el('tr', {}, ...['ev.c.f', 'ev.c.m', 'ev.c.v', 'ev.c.s'].map((k) => el('th', {}, t(k))));
  const rows = EV.rows.map((r: any) => el('tr', { class: `ev-${r.kind}`, 'data-row': r.id }, el('td', {}, el('span', { class: `ev-tag ev-tag-${r.kind}` }, t(`ev.k.${r.kind}`)), ' ', r.factor[L]),
    el('td', {}, r.measure[L]), el('td', { class: 'num' }, r.value), el('td', {}, el('a', { href: `logs/#${r.exp}` }, r.exp))));
  $('ev-t').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
}


// ---------------------------------------------------------------- shared helpers
const row = (k: string, ...v: (Node | string)[]) => el('tr', {}, el('th', { scope: 'row' }, t(k)), el('td', {}, ...v));
function onNear(id: string, fn: () => void) {
  const e = $(id); let done = false; const go = () => { if (!done) { done = true; fn(); } };
  if (typeof IntersectionObserver !== 'function') { go(); return; }
  const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '400px' }); io.observe(e);
}

// ---------------------------------------------------------------- Q1: MRI slice, expert vs automatic labels, click to identify
// V5: identity comes from per-pixel label rasters (ref_lab / pred_lab, same crop and orientation as the displayed overlays; RGB is not
// unique: 38 structures share 33 colours). The selection is stored as identity (slice, pixel, label index per overlay); the readout is
// generated from anatName(id) in the current language and the current overlay on every render.
let mriMode: 'ref' | 'pred' | 'err' = 'ref'; let mriIdx = 8;
type MriPick = { slice: number; x: number; y: number; ref: number | null; pred: number | null };
let mriPick: MriPick | null = null; let pickSeq = 0;
const labCache = new Map<string, Promise<{ w: number; h: number; d: Uint8ClampedArray } | null>>();
function labels(path: string | undefined) {
  if (!path) return Promise.resolve(null);
  if (!labCache.has(path)) labCache.set(path, new Promise((res) => {
    const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(im, 0, 0); res({ w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data }); };
    im.onerror = () => res(null); im.src = `./demo-data/${path}`;
  }));
  return labCache.get(path)!;
}
const structOf = (idx: number | null) => (idx ? MRI?.structures.find((s: any) => s.index === idx) ?? null : null);
function pickText(): string {
  const p = mriPick; if (!p) return t('q1.pick');
  const nm = (idx: number | null) => { const s = structOf(idx); return s ? anatName(s.id, s.name) : null; };
  const score = (idx: number | null) => { const s = structOf(idx); if (!s) return t('q1.none'); const a = ANAT?.structures.find((x: any) => x.id === s.id);
    return a?.dice != null ? t('q1.hit', { n: nm(idx)!, d: fmt(a.dice, 2), h: fmt(a.hd95_mm, 1) }) : t('q1.hit0', { n: nm(idx)! }); };
  if (mriMode === 'ref') return p.ref === null ? t('q1.unavail') : `${t('q1.at.ref')} · ${score(p.ref)}`;
  if (mriMode === 'pred') return p.pred === null ? t('q1.unavail') : `${t('q1.at.pred')} · ${score(p.pred)}`;
  if (p.ref === null || p.pred === null) return t('q1.unavail');
  if (!p.ref && !p.pred) return t('q1.e.bg');
  if (p.ref === p.pred) return t('q1.e.agree', { n: nm(p.ref)! });
  if (p.ref && !p.pred) return t('q1.e.fn', { n: nm(p.ref)! });
  if (!p.ref && p.pred) return t('q1.e.fp', { n: nm(p.pred)! });
  return t('q1.e.conf', { a: nm(p.ref)!, b: nm(p.pred)! });
}
function renderPick() {
  const txt = pickText(); $('mri-info').textContent = txt;
  const sid = (i: number | null) => structOf(i)?.id ?? (i === 0 ? 'background' : null);
  hooks.mriPick = mriPick ? { slice: mriPick.slice, x: mriPick.x, y: mriPick.y, ref: sid(mriPick.ref), pred: sid(mriPick.pred), mode: mriMode, text: txt } : null;
}
function q1() {
  if (!MRI) return;
  const sl = MRI.views.axial.slices; const s = sl[mriIdx];
  const img = $('mri-img') as HTMLImageElement; const ov = $('mri-ov') as HTMLImageElement;
  img.src = `./demo-data/${s.img}`; ov.src = `./demo-data/${s[mriMode]}`; img.alt = t('q1.alt', { pos: fmt(s.position_mm, 0) });
  $('mri-pos').textContent = t('q1.pos', { pos: fmt(s.position_mm, 0) });
  document.querySelectorAll<HTMLButtonElement>('#mri-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === mriMode)));
  const f = FACTS;
  $('q1-find').textContent = t('q1.find', { d: fmt(f.dice_vl ?? NaN, 2), m: fmt(f.dice_mean ?? NaN, 2), n: f.n_scored ?? '—' });
  $('q1-t').replaceChildren(el('tbody', {},
    row('q1.m.seg', t('q1.v.seg', { d: fmt(f.dice_mean ?? NaN, 2), n: f.n_scored ?? '—', med: fmt(f.dice_median ?? NaN, 2) })),
    row('q1.m.vl', t('q1.v.vl', { d: fmt(f.dice_vl ?? NaN, 2), h: fmt(f.hd95_vl ?? NaN, 1) })),
    row('q1.m.hd', t('q1.v.hd', { h: fmt(f.hd95_median ?? NaN, 1), n: f.n_scored ?? '—' })),
    row('q1.m.hard', t('q1.v.hard')),
    row('q1.m.mesh', t('q1.v.mesh')),
    row('q1.m.prov', t('q1.v.prov'))));
  renderPick();
}
function q1Init() {
  const s = $('mri-s') as HTMLInputElement; s.oninput = () => { mriIdx = +s.value; mriPick = null; pickSeq++; q1(); };
  document.querySelectorAll<HTMLButtonElement>('#mri-mode button').forEach((b) => (b.onclick = () => { mriMode = b.dataset.m as any; q1(); }));   // same pixel, re-evaluated for the new overlay
  const cv = $('mri-pick') as HTMLCanvasElement;
  cv.addEventListener('click', async (e) => {
    if (!MRI) return; const slice = mriIdx; const s = MRI.views.axial.slices[slice]; const seq = ++pickSeq;
    const im = $('mri-img') as HTMLImageElement; const r = im.getBoundingClientRect(); const W = im.naturalWidth || cv.width, H = im.naturalHeight || cv.height;
    const k = Math.min(r.width / W, r.height / H), ox = r.left + (r.width - W * k) / 2, oy = r.top + (r.height - H * k) / 2;   // displayed content rectangle
    const x = Math.floor((e.clientX - ox) / k), y = Math.floor((e.clientY - oy) / k);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const [lr, lp] = await Promise.all([labels(s.ref_lab), labels(s.pred_lab)]);
    if (seq !== pickSeq || slice !== mriIdx) return;                                                 // a newer click or slice change wins
    const at = (L: { w: number; h: number; d: Uint8ClampedArray } | null) => (L && L.w === W && L.h === H ? L.d[(y * W + x) * 4] : null);
    mriPick = { slice, x, y, ref: at(lr), pred: at(lp) }; renderPick();
  });
}

// ---------------------------------------------------------------- Q2: one clock — knee angle, VM sEMG, excitation, activation proxy
let q2i = 306;
function q2() {
  const S = SIG; if (!S) return;
  const n = S.time.length, W = 560, rh = 46, H = rh * 4 + 22, l = 96, r = 8; const x = (tt: number) => l + (tt / S.time[n - 1]) * (W - l - r);
  const poly = (ts: number[], v: number[], lo: number, hi: number, row: number, cls: string, stride = 1) => {
    let d = ''; for (let i = 0; i < v.length; i += stride) d += `${x(ts[i]).toFixed(1)},${(row * rh + rh - 4 - ((v[i] - lo) / (hi - lo)) * (rh - 10)).toFixed(1)} `;
    return `<polyline class="sg-l ${cls}" points="${d}"/>`;
  };
  const vm = S.channels.VM; const bp = vm.bandpass_mV_250hz as number[]; const tb = bp.map((_, i) => S.emg_vm_bandpass_250hz.time0 + i * S.emg_vm_bandpass_250hz.dt);
  const bmax = Math.max(...bp.map(Math.abs)); const kmin = Math.min(...S.knee_deg), kmax = Math.max(...S.knee_deg);
  const lab = (row: number, k: string) => `<text class="sg-tx" x="2" y="${row * rh + 16}">${esc(t(k))}</text>`;
  const cx = x(S.time[q2i]);
  $('q2-sig').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('q2.aria'))}" xmlns="${svgNS}">` +
    [0, 1, 2, 3].map((i) => `<line class="sg-ax" x1="${l}" x2="${W - r}" y1="${i * rh + rh - 4}" y2="${i * rh + rh - 4}"/>`).join('') +
    poly(S.time, S.knee_deg, kmin, kmax, 0, 'sg-q') + poly(tb, bp, -bmax, bmax, 1, 'sg-emg') + poly(S.time, vm.excitation_50hz, 0, 1, 2, 'sg-e') + poly(S.time, vm.activation_50hz, 0, 1, 3, 'sg-a') +
    lab(0, 'q2.r.q') + lab(1, 'q2.r.emg') + lab(2, 'q2.r.e') + lab(3, 'q2.r.a') +
    `<line class="sg-c" x1="${cx}" x2="${cx}" y1="0" y2="${rh * 4}"/>` +
    `<text class="sg-tx" x="${l}" y="${H - 4}">0 s</text><text class="sg-tx" x="${W - r}" y="${H - 4}" text-anchor="end">${fmt(S.time[n - 1], 1)} s</text></svg>`;
  // knee stick figure: thigh fixed (seated), shank at the recorded flexion angle (goniometer)
  const q = S.knee_deg[q2i]; const a = (q * Math.PI) / 180;
  $('q2-read').innerHTML = `${esc(t('q2.read', { t: fmt(S.time[q2i], 2), q: fmt(q, 1), a: fmt(vm.activation_50hz[q2i], 2), e: fmt(vm.excitation_50hz[q2i], 2) }))} ` +
    `<svg viewBox="0 0 60 40" width="60" height="40" aria-hidden="true" style="vertical-align:middle"><line class="stk-th" x1="4" y1="10" x2="30" y2="10"/><line class="stk-sh" x1="30" y1="10" x2="${(30 + 24 * Math.cos(a)).toFixed(1)}" y2="${(10 + 24 * Math.sin(a)).toFixed(1)}"/><circle class="stk-j" cx="30" cy="10" r="2.5"/></svg>`;
  const ch = Object.entries(S.channels).map(([k, v]: any) => `${k}${v.noise_level ? ' (' + t('q2.noise') + ')' : ''}`).join(', ');
  $('q2-t-info').replaceChildren(el('tbody', {},
    row('q2.m.clock', t('q2.v.clock', { n: n, dt: fmt((S.time[1] - S.time[0]) * 1000, 0) })),
    row('q2.m.ch', ch, ' · ', t('q2.v.vl')),
    row('q2.m.norm', t('q2.v.norm')), row('q2.m.dyn', t('q2.v.dyn', { ta: fmt(S.tau_act_s * 1000, 0), td: fmt(S.tau_deact_s * 1000, 0) })),
    row('q2.m.disp', t('q2.v.disp')), row('q2.m.prov', t('q2.v.prov'))));
  hooks.q2 = { i: q2i, t: S.time[q2i], q, a: vm.activation_50hz[q2i] };
}
function q2Init() {
  const s = $('q2-t') as HTMLInputElement; s.oninput = () => { q2i = +s.value; q2(); };
  onNear('q2', async () => { try { SIG = await getJSON('signals/emg_uci_n1_seated.json'); s.max = String(SIG.time.length - 1); q2(); } catch (e) { $('q2-sig').textContent = String(e); } });
}

// ---------------------------------------------------------------- Q3: settings of the deployed model variant
function q3() {
  const v = F1?.variant; if (!v) return;
  $('q3-cfg').replaceChildren(el('tbody', {},
    row('q3.c.mesh', t('q3.v.mesh')), row('q3.c.mat', t('q3.v.mat', { c10: fmt(v.c10_Pa / 1000, 0), k: v.kappa_Pa.toExponential(0) })),
    row('q3.c.fib', t('q3.v.fib')), row('q3.c.bc', t('q3.v.bc', { kt: v.k_tendon_Npm.toExponential(0) })),
    row('q3.c.contact', t('q3.v.contact', { c: '1e-5', d: v.contact_damping_Nspm })), row('q3.c.solver', t('q3.v.solver')),
    row('q3.c.kin', t('q3.v.kin')), row('q3.c.runs', t('q3.v.runs', { a: F1.run_active, p: F1.run_passive }))));
}

// ---------------------------------------------------------------- Q4: evaluation matrix + local quality trace
function q4() {
  const f = FACTS; const g = EV?.gate; const pg = EV?.promotion;
  const st = (k: 'done' | 'part' | 'open') => el('span', { class: `st-${k}` }, t(`q4.s.${k}`));
  const rows: [string, string, string, string, 'done' | 'part' | 'open', string][] = [
    ['q4.r.anat', 'q4.c.anat', 'q4.d.anat', t('q4.v.anat', { d: fmt(f.dice_mean ?? NaN, 2), n: f.n_scored ?? '—' }), 'done', 'E03'],
    ['q4.r.kin', 'q4.c.kin', 'q4.d.kin', t('q4.v.kin', { e: fmt(f.ik_max ?? NaN, 2), n: f.ik_frames ?? '—', h: fmt(f.hjc ?? NaN, 1) }), 'done', 'E08'],
    ['q4.r.emg', 'q4.c.emg', 'q4.d.emg', t('q4.v.emg'), 'part', 'E10'],
    ['q4.r.num', 'q4.c.num', 'q4.d.num', t('q4.v.num', { b: fmt(f.beam_err_pct ?? NaN, 2) }), 'done', 'E21'],
    ['q4.r.gate', 'q4.c.gate', 'q4.d.gate', g && pg ? t('q4.v.gate', { f: pg.frame, ja: fmt(pg.frame42.active.J_min, 2), jp: fmt(pg.frame42.passive.J_min, 2), pa: fmt(pg.frame42.active.penetration_VI_mm, 1),
      pp: fmt(pg.frame42.passive.penetration_VI_mm, 1), v: fmt(g.active.volume_change_absmax * 100, 2), n: pg.n_admissible_frames, N: pg.n_frames, x: pg.inadmissible_frames.join(', '),
      rp: fmt(EV?.boundary?.rerun?.frame42_penetration_VI_mm ?? NaN, 2) }) : '—', 'part', 'E25'],
    ['q4.r.bnd', 'q4.c.bnd', 'q4.d.bnd', EV?.boundary ? t('q4.v.bnd', { dr: fmt(EV.boundary.distributed.paired_frame42_mm, 1), da: EV.boundary.distributed.n_admissible_frames, N: EV.boundary.distributed.n_frames,
      j0: fmt(EV.boundary.m3_full_worst_J, 3), j1: fmt(EV.boundary.distributed.full_worst_J, 2) }) : '—', 'part', 'E30'],
    ['q4.r.vivo', 'q4.c.vivo', 'q4.d.vivo', t('q4.v.vivo'), 'open', 'plan'],
    ['q4.r.gen', 'q4.c.gen', 'q4.d.gen', t('q4.v.gen'), 'open', 'plan'],
  ];
  const head = el('tr', {}, ...['q4.h.what', 'q4.h.comp', 'q4.h.den', 'q4.h.res', 'q4.h.st', 'q4.h.ev'].map((k) => el('th', {}, t(k))));
  $('q4-t').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows.map(([w, c, d, r, s, e]) => el('tr', {}, el('td', {}, t(w)), el('td', {}, t(c)), el('td', {}, t(d)), el('td', {}, r), el('td', {}, st(s)),
    el('td', {}, e === 'plan' ? el('a', { href: 'proposal/#validation' }, t('q4.plan')) : el('a', { href: `logs/#${e}` }, e))))));
  // worst element J per recorded frame of the full active trial (clip scalars = every recorded output frame of the run)
  const FULL = EV?.fullJ;
  if (FULL) {
    const J = FULL.min_detF as number[], T = FULL.time_s as number[]; const n = J.length, W = 600, H = 150, l = 34, r = 8, tp = 8, bt = 22;
    const x = (i: number) => l + ((T[i] - T[0]) / (T[n - 1] - T[0])) * (W - l - r), y = (v: number) => tp + (1 - v) * (H - tp - bt);
    const k = J.indexOf(Math.min(...J));
    $('q4-plot').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('q4.aria', { j: fmt(J[k], 3), tt: fmt(T[k], 2) }))}" xmlns="${svgNS}">` +
      [0, 0.5, 1].map((v) => `<line class="sg-ax" x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}"/><text class="qj-tx" x="${l - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('') +
      `<polyline class="qj-l" points="${J.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>` +
      `<circle class="qj-pt" cx="${x(k)}" cy="${y(J[k])}" r="3.5"/><text class="qj-tx" x="${x(k) + 6}" y="${y(J[k]) - 4}">${esc(t('q4.min', { j: fmt(J[k], 3), tt: fmt(T[k], 2) }))}</text>` +
      `<text class="qj-tx" x="${l}" y="${H - 6}">0 s</text><text class="qj-tx" x="${W - r}" y="${H - 6}" text-anchor="end">${fmt(T[n - 1] - T[0], 1)} s</text>` +
      `<text class="qj-tx" x="${(l + W) / 2}" y="${H - 6}" text-anchor="middle">${esc(t('q4.ax'))}</text></svg>`;
  }
}

// ---------------------------------------------------------------- 5: project management (compact; detail in the report)
function pm() {
  const root = $('pm-root'); if (!PLAN?.poc) { root.textContent = t('pp.b.na'); return; }
  const L = PLAN.levels?.L2; const d = el('div', { class: 'pm' });
  const data = el('table', { class: 'data q-t' }, el('tbody', {},
    row('pm.d.now', t('pm.v.now')),
    row('pm.d.pilot', t('pm.v.pilot')),
    row('pm.d.store', L ? t('pm.v.store', { raw: fmt(L.storage_GB.raw_total, 0), prim: fmt(L.storage_GB.primary_total, 0), bak: fmt(L.storage_GB.backup_archive, 0), n: L.subjects }) : '—'),
    row('pm.d.ann', L ? t('pm.v.ann', { a: fmt(L.annotation_h.model_assisted, 0), m: fmt(L.annotation_h.manual, 0), e: fmt(L.annotation_h.expert_review, 0), n: L.subjects }) : '—')));
  d.append(el('h3', { class: 'tt' }, t('pm.t.data')), el('div', { class: 'table-wrap' }, data), el('h3', { class: 'tt' }, t('pm.t.time')), gantt(PLAN),
    el('h3', { class: 'tt' }, t('pm.t.res')), budget(PLAN));
  root.replaceChildren(d);
}

const GLOSSARY = ['gl.vl', 'gl.vm', 'gl.vi', 'gl.semg', 'gl.proxy', 'gl.ctrl', 'gl.dice', 'gl.rms', 'gl.csa', 'gl.fem'];
function glossary() { $('gl-list').replaceChildren(...GLOSSARY.flatMap((k) => { const [term, def] = t(k).split('|'); return [el('dt', {}, term), el('dd', {}, def ?? '')]; })); }

function footer() { $('foot-build').textContent = build ? t('foot.build', { commit: String(build.commit).slice(0, 7), time: build.build_time }) : ''; }

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  q1Init(); q2Init();
  const [f1, ev, facts, b] = await Promise.all([getJSON('figure1/figure1.json').catch(() => null), getJSON('evidence.json').catch(() => null),
    getJSON('facts.json').catch(() => ({})), getJSON('build-info.json').catch(() => null)]);
  F1 = f1; EV = ev; FACTS = facts; build = b; hooks.f1 = F1;
  pairCtl();
  const all = () => { f1Text(); method(); evidence(); q1(); q2(); q3(); q4(); pm(); glossary(); footer(); pairButtons(); if (pair) setCursor(pair.displayedFrame()); };
  onNear('q1', async () => { [MRI, ANAT] = await Promise.all([getJSON('mri/mri.json'), getJSON('anatomy/anatomy.json')]); q1(); });
  onNear('pm', async () => { PLAN = await getJSON('planning.json').catch(() => null); pm(); });
  all(); onLang(all);
  // language switch keeps the reading position: anchor = first block whose top is at/below the header
  let keep: { el: Element; top: number } | null = null;
  const blocks = () => [...document.querySelectorAll('main .tb, main figure, main h2, main h3, main .q-grid, main table, main .lim, main p.pr, main dl')];
  onBeforeLang(() => { const hdr = (document.querySelector('.topbar') as HTMLElement | null)?.offsetHeight ?? 0;
    const el = blocks().find((e) => e.getBoundingClientRect().bottom > hdr + 4); keep = el ? { el, top: el.getBoundingClientRect().top } : null; });
  onLang(() => { if (keep && window.scrollY > 0) window.scrollBy(0, keep.el.getBoundingClientRect().top - keep.top); keep = null; });
  hooks.ready = true;
}
main();
