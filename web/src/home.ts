// Final homepage (HSMR-style research page): title + resources → Figure 1 (four synchronized animations, offline-rendered) →
// Figure 2 (muscle dynamics: anatomical snapshots + recorded signals on one time axis) → Figure 3 (compact method) → More Results
// (Q1–Q4, one result each with a details link) → Project Management → footer. No WebGL, GLB or FEM binary on this page; the full
// interactive viewer is the /demo/ destination. Figures 1–3 are static markup in the initial HTML (vite.config.ts) and re-rendered here.
import './site.css';
import './home.css';
import './paired_preview.css';
import { initI18n, mountSwitch, onLang, onBeforeLang, t, setLang, getLang, registerDict, anatName } from './i18n';
import { en as hmEn, zh as hmZh } from './locales/home';
import { el, fmt, getJSON } from './data';
import { LEGACY } from './home.legacy';
import { mountMethodFigure, methodData } from './method_fig';
import './method_fig.css';
import { figure1HTML, figure2HTML, f2Frames, f1Motions, motionPanel } from './figures';
import { TeaserPlayer } from './figure1_player';
import { PairedPreview, metaFromFigure1, PairState } from './paired_preview';
import { en as ppEn, zh as ppZh } from './locales/proposal';
import { gantt, budget } from './planning_view';

registerDict(ppEn, ppZh); registerDict(hmEn, hmZh);
const $ = (id: string) => document.getElementById(id)!;
const hooks: any = { setLang, getLang }; (window as any).__mimdt = hooks;
let F1: any = null; let EV: any = null; let FACTS: any = {}; let build: any = null; let PLAN: any = null; let MRI: any = null; let ANAT: any = null; let SIG: any = null;
let M1: any = null; let M2: any = null;

function legacy() {
  const g = LEGACY[location.hash]; if (!g) return;
  if (g.startsWith('#')) { history.replaceState(null, '', g); document.querySelector(g)?.scrollIntoView(); } else location.replace(g);
}
legacy(); window.addEventListener('hashchange', legacy);
const svgNS = 'http://www.w3.org/2000/svg';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function median(a: number[]) { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; }

// ---------------------------------------------------------------- Figure 1: four synchronized animations
let teaser: TeaserPlayer | null = null;
function figure1() {
  const host = $('figure1'); const keepPaused = teaser?.userPaused ?? false;
  if (!teaser) {   // the static markup (build) is hydrated in place: no reload of the videos, ever
    if (!host.querySelector('.f1g')) host.innerHTML = figure1HTML(getLang(), M1);
    const fps = { mri: M1?.panels?.A?.fps ?? 25, motion: M1?.panels?.C?.fps ?? 25 };
    teaser = new TeaserPlayer(host, fps); hooks.teaser = teaser; teaser.userPaused = keepPaused;
    teaser.onState = (on) => { const b = $('f1g-play'); b.textContent = t(on ? 'f1g.pause' : 'f1g.play'); b.setAttribute('aria-pressed', String(on)); };
    $('f1g-play').onclick = () => { if (teaser!.playing()) teaser!.pause(true); else teaser!.play(true); };
    teaser.observe(host.querySelector('.f1g-grid')!);
    if ('requestIdleCallback' in window) (window as any).requestIdleCallback(() => teaser?.warm(), { timeout: 1200 }); else setTimeout(() => teaser?.warm(), 300);
  }
  // language: only labels, selector, method line and caption change (the videos stay mounted)
  const tmp = document.createElement('div'); tmp.innerHTML = figure1HTML(getLang(), M1, './', motionId);
  const moves = host.querySelector('.f1g-moves'), nmoves = tmp.querySelector('.f1g-moves'); if (moves && nmoves) moves.innerHTML = nmoves.innerHTML;
  const meth = host.querySelector('#f1g-method'), nmeth = tmp.querySelector('#f1g-method'); if (meth && nmeth) meth.innerHTML = nmeth.innerHTML;
  host.querySelectorAll<HTMLButtonElement>('.f1g-mv').forEach((b) => { b.onclick = () => selectMotion(b.dataset.motion!); });
  host.querySelectorAll('.f1g-label').forEach((e, i) => { const n = tmp.querySelectorAll('.f1g-label')[i]; if (n) e.innerHTML = n.innerHTML; });
  host.querySelectorAll('video.f1g-v').forEach((e, i) => { const n = tmp.querySelectorAll('video.f1g-v')[i]; if (n) e.setAttribute('aria-label', n.getAttribute('aria-label') ?? ''); });
  const cap = host.querySelector('.f1g-cap'), ncap = tmp.querySelector('.f1g-cap'); if (cap && ncap) cap.innerHTML = ncap.innerHTML;
  teaser.onState?.(teaser.playing());
}

// movement selection (lower pair): one authoritative id; both panels switch together; a later click wins
let motionId: string | undefined; let motionVersion = 0;
async function selectMotion(id: string) {
  const mo = f1Motions(M1).find((x) => x.id === id); if (!mo || !teaser || id === (motionId ?? f1Motions(M1)[0]?.id)) return;
  const v = ++motionVersion; motionId = id; figure1();                                  // labels, pressed state and method line first
  const a = motionPanel(mo, 'master')!, b = motionPanel(mo, 'follower')!;
  const src = (x: typeof a) => ({ mp4: './' + x.file, webm: './' + x.webm, poster: './' + x.poster, mp4type: x.mp4type, webmtype: x.webmtype });
  hooks.motion = { id, switching: true };
  const ok = await teaser.swapPair('motion', src(a), src(b), mo.fps);
  if (v === motionVersion) hooks.motion = { id, switching: false, committed: ok };
}

// ---------------------------------------------------------------- Figure 2: snapshots + signals, selection without layout change
let f2Sel = 0;
function figure2() {
  const host = $('figure2'); if (!M2) return;
  const fig = host.querySelector('.f2'); const tmp = document.createElement('div'); tmp.innerHTML = figure2HTML(getLang(), M2);
  if (!fig) host.append(tmp.firstElementChild!, ...[...tmp.children]);
  else {   // keep the images mounted; swap only text and the SVG
    fig.querySelectorAll('.f2-lab').forEach((e, i) => { e.innerHTML = tmp.querySelectorAll('.f2-lab')[i]?.innerHTML ?? ''; });
    fig.querySelectorAll('.f2-role').forEach((e, i) => { e.innerHTML = tmp.querySelectorAll('.f2-role')[i]?.innerHTML ?? ''; });
    fig.querySelectorAll('.f2-snap img').forEach((e, i) => { e.setAttribute('alt', tmp.querySelectorAll('.f2-snap img')[i]?.getAttribute('alt') ?? ''); });
    $('f2-plot').innerHTML = tmp.querySelector('#f2-plot')!.innerHTML; fig.querySelector('.f2-cap')!.innerHTML = tmp.querySelector('.f2-cap')!.innerHTML;
  }
  const select = (k: number) => { f2Sel = f2Sel === k ? 0 : k; host.querySelectorAll<HTMLElement>('[data-t]').forEach((e) => { const on = +e.dataset.t! === f2Sel; e.classList.toggle('sel', on); if (e.matches('button')) e.setAttribute('aria-pressed', String(on)); });
    hooks.f2 = { selected: f2Sel, frame: f2Sel ? f2Frames(M2)[f2Sel - 1] : null }; };
  host.querySelectorAll<HTMLElement>('.f2-snap, .f2-mk').forEach((e) => { e.onclick = () => select(+e.dataset.t!); e.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(+e.dataset.t!); } }; });
  if (f2Sel) { const k = f2Sel; f2Sel = 0; select(k); }
  hoverPlot();
}
/** hover readout on the signal plot (absolutely positioned tooltip: no layout change) */
function hoverPlot() {
  const svg = document.querySelector<SVGSVGElement>('#f2-plot svg'); const tip = $('f2-tip'); const S = M2?.signals; if (!svg || !S) return;
  const time: number[] = S.t_s ?? []; const K: number[] = S.knee_deg?.values ?? []; const A: number[] = S.activation?.values ?? []; const vb = svg.viewBox.baseVal; const l = 118, r = 18;
  const hl = svg.querySelector('.f2-hover') as SVGGElement, line = svg.querySelector('.f2-hl') as SVGLineElement;
  svg.onmousemove = (ev) => {
    const b = svg.getBoundingClientRect(); const X = ((ev.clientX - b.left) / b.width) * vb.width; if (X < l || X > vb.width - r) { hl.setAttribute('visibility', 'hidden'); tip.hidden = true; return; }
    const tt = time[0] + ((X - l) / (vb.width - l - r)) * (time[time.length - 1] - time[0]); let i = 0; while (i < time.length - 1 && time[i + 1] <= tt) i++;
    line.setAttribute('x1', String(X)); line.setAttribute('x2', String(X)); hl.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.style.left = `${((X / vb.width) * 100).toFixed(1)}%`;
    tip.textContent = t('f2.tip', { t: fmt(time[i], 2), q: fmt(K[i], 1), a: fmt(A[i], 2) });
  };
  svg.onmouseleave = () => { hl.setAttribute('visibility', 'hidden'); tip.hidden = true; };
}

// ---------------------------------------------------------------- Figure 3: compact method graph
function method() { mountMethodFigure($('method'), getLang(), methodData(F1, FACTS, EV), { variant: 'compact', root: './' }); }

// ---------------------------------------------------------------- Q3: activation on / off, one shared paired movie (paired_preview.ts)
let pair: PairedPreview | null = null;
function p2Params() { const s = F1; return s ? { rms: fmt(s.rigid_aligned_rms_mm, 1), knee: fmt(s.knee_deg, 1), med: fmt(median(s.trace.rms_mm), 1), t: fmt(s.time_s, 2) } : {}; }
function p2Text() { if (!F1) return; const p: any = p2Params(); document.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => { e.innerHTML = t(e.dataset.k!, p); }); }
function setCursor(k: number) {
  if (!pair || !F1) return; const m = pair.meta;
  $('f1-vread').textContent = t('p2.read', { t: fmt(m.time[k], 2), k, n: m.frames - 1, q: fmt(m.knee[k], 1), a: fmt(m.act[k], 2) }) + (m.excluded.includes(k) ? t('p2.qc') : '');
  ($('f1-3d') as HTMLAnchorElement).href = `demo/?clip=uci_cycle_active&frame=${k}&paused=1`;
  hooks.pair = { state: pair.state, frame: k, userPaused: pair.userPaused };
}
function pairButtons(s: PairState = pair?.state ?? 'poster') {
  const b = $('f1-play') as HTMLButtonElement; const playing = s === 'playing' || s === 'loading';
  b.disabled = s === 'failed'; b.textContent = s === 'failed' ? t('p2.fail') : t(playing ? 'p2.pause' : 'p2.play'); b.setAttribute('aria-pressed', String(playing));
}
function pairCtl() {
  if (!F1?.video || pair) return; const v = $('f1-video') as HTMLVideoElement;
  pair = new PairedPreview(v, metaFromFigure1(F1, EV), { frame: setCursor, state: (st) => { pairButtons(st); if (pair) hooks.pair = { ...hooks.pair, state: st }; } });
  hooks.pairObj = pair; pair.observe($('fig-paired'));
  $('f1-play').onclick = () => { if (!pair) return; if (pair.state === 'playing' || pair.state === 'loading') pair.pause(true); else pair.play(true); };
  $('f1-3d').addEventListener('click', () => pair?.pause(true));
  setCursor(pair.displayedFrame()); pairButtons();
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
  const [f1, ev, facts, b, m1, m2] = await Promise.all([getJSON('figure1/figure1.json').catch(() => null), getJSON('evidence.json').catch(() => null),
    getJSON('facts.json').catch(() => ({})), getJSON('build-info.json').catch(() => null),
    fetch('./media/figure1/figure1_media.json').then((r) => (r.ok ? r.json() : null)).catch(() => null), fetch('./media/figure2/figure2.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
  F1 = f1; EV = ev; FACTS = facts; build = b; M1 = m1; M2 = m2; hooks.f1 = F1; hooks.m1 = M1; hooks.m2 = M2;
  pairCtl();
  const all = () => { figure1(); figure2(); method(); p2Text(); q1(); q2(); q4(); pm(); glossary(); footer(); pairButtons(); if (pair) setCursor(pair.displayedFrame()); };
  onNear('q1', async () => { [MRI, ANAT] = await Promise.all([getJSON('mri/mri.json'), getJSON('anatomy/anatomy.json')]); q1(); });
  onNear('pm', async () => { PLAN = await getJSON('planning.json').catch(() => null); pm(); });
  all(); onLang(all);
  let keep: { el: Element; top: number } | null = null;
  const blocks = () => [...document.querySelectorAll('main .hp-title, main figure, main h2, main h3, main .mr-grid, main table, main p, main dl')];
  onBeforeLang(() => { const hdr = (document.querySelector('.topbar') as HTMLElement | null)?.offsetHeight ?? 0;
    const e = blocks().find((x) => x.getBoundingClientRect().bottom > hdr + 4); keep = e ? { el: e, top: e.getBoundingClientRect().top } : null; });
  onLang(() => { if (keep && window.scrollY > 0) window.scrollBy(0, keep.el.getBoundingClientRect().top - keep.top); keep = null; });
  hooks.ready = true;
}
main();
