// Homepage Figures 1 and 2 (final HSMR-style page). Pure string generation from the media manifests written by
// scripts/32_homepage_media.py (media/figure1/figure1_media.json, media/figure2/figure2.json), so the build can put the same markup
// (posters, intrinsic sizes, labels) into the static index.html and the page re-renders it on a language switch. No WebGL anywhere.
type L2 = [string, string];
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (x: number | undefined, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—');

// ------------------------------------------------------------------ Figure 1: four synchronized animations (two pairs)
export const F1_PANELS: { id: string; key: string; pair: 'mri' | 'motion'; role: 'master' | 'follower'; letter: string; label: L2 }[] = [
  { id: 'mri_input', key: 'mri-input', pair: 'mri', role: 'master', letter: 'a', label: ['MRI input', 'MRI 输入'] },
  { id: 'auto_segmentation', key: 'automatic-segmentation', pair: 'mri', role: 'follower', letter: 'b', label: ['Automatic Segmentation (MuscleMap)', '自动分割（MuscleMap）'] },
  { id: 'full_anatomy', key: 'full-anatomy', pair: 'motion', role: 'master', letter: 'c', label: ['Full anatomical motion', '完整解剖运动'] },
  { id: 'muscle_closeup', key: 'muscle-closeup', pair: 'motion', role: 'follower', letter: 'd', label: ['Muscle deformation close-up', '肌肉形变特写'] },
];
/** movement examples with existing outputs (media manifest `motions`; first = default) */
export function f1Motions(m: any): any[] { return Array.isArray(m?.motions) && m.motions.length ? m.motions : []; }
const strip = (s?: string) => (s ? s.replace(/^.*media\/figure1\//, '') : undefined);
/** sources of one lower panel for one movement */
export function motionPanel(mo: any, role: 'master' | 'follower') {
  const e = role === 'master' ? mo?.full_anatomy : mo?.muscle_closeup; if (!e) return null;
  const base = 'media/figure1/';
  return { file: base + strip(e.file), webm: base + strip(e.webm), poster: base + strip(e.poster), w: e.width ?? 800, h: e.height ?? 600,
    mp4type: e.mp4?.codec ?? e.codec_mp4 ?? 'avc1.640028', webmtype: e.webm_info?.codec ?? e.codec_webm ?? 'vp9', fps: mo.fps, frames: mo.frame_count };
}
/** the manifest may key panels by id or by file stem; returns {file, webm, poster, width, height, codecs...} */
export function f1Panel(m: any, p: typeof F1_PANELS[number], motion?: any) {
  if (p.pair === 'motion') { const mo = motion ?? f1Motions(m)[0]; const x = mo ? motionPanel(mo, p.role) : null; if (x) return { ...x, provenance: undefined }; }
  const P = m?.panels ?? m ?? {};
  const e = P[p.letter.toUpperCase()] ?? P[p.id] ?? P[p.key] ?? Object.values(P).find((x: any) => typeof x?.file === 'string' && x.file.includes(p.key)) ?? {};
  const base = 'media/figure1/';
  return { file: base + (strip(e.file) ?? `${p.key}.mp4`), webm: base + (strip(e.webm) ?? `${p.key}.webm`), poster: base + (strip(e.poster) ?? `${p.key}-poster.webp`),
    w: e.width ?? 800, h: e.height ?? 600, mp4type: e.mp4?.codec ?? 'avc1.640028', webmtype: e.webm_info?.codec ?? 'vp9',
    fps: e.fps, frames: e.frame_count ?? e.frames, provenance: e.provenance_label };
}
const F1_CAP: { h: L2; body: L2 } = {
  h: ['Figure 1. From MRI-derived anatomy to motion-driven muscle deformation.', '图 1. 从 MRI 解剖到运动驱动的肌肉形变。'],
  body: ['Top: the MRI and its automatic segmentation, slice by slice. Bottom: the complete reconstructed anatomy following the selected movement, and a close-up of the FEM-simulated vastus lateralis at the same solver frames (slowed playback). MRI-derived anatomy with transferred motion and EMG recordings.',
    '上：MRI 及其自动分割，逐层同步。下：完整重建解剖随所选动作运动，以及同一求解帧的有限元仿真股外侧肌特写（慢速播放）。基于 MRI 的解剖，结合迁移的运动与肌电记录。'],
};
const pickL = (lang: 'en' | 'zh', o: any, fb = '') => (o ? (typeof o === 'string' ? o : o[lang] ?? o.en ?? fb) : fb);
export function figure1HTML(lang: 'en' | 'zh', m: any, root = './', motionId?: string): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]);
  const motions = f1Motions(m); const mo = motions.find((x) => x.id === motionId) ?? motions[0];
  const sub = (p: typeof F1_PANELS[number]) => (!mo || p.pair !== 'motion' ? '' : p.role === 'master' ? pickL(lang, mo.label) : pickL(lang, mo.method));
  const panel = (p: typeof F1_PANELS[number]) => {
    const e = f1Panel(m, p, mo);
    return `<div class="f1g-panel" data-panel="${p.id}"><div class="f1g-media" style="aspect-ratio:${e.w} / ${e.h}">` +
      `<video class="f1g-v" data-pair="${p.pair}" data-role="${p.role}" muted playsinline loop preload="none" width="${e.w}" height="${e.h}" poster="${root}${e.poster}" aria-label="${esc(L(p.label))}">` +
      `<source data-src="${root}${e.file}" type='video/mp4; codecs="${esc(e.mp4type)}"' /><source data-src="${root}${e.webm}" type='video/webm; codecs="${esc(e.webmtype)}"' /></video></div>` +
      `<p class="f1g-label"><b>${p.letter}</b> <span class="f1g-lt">${esc(L(p.label))}</span>${sub(p) ? ` · <span class="f1g-sub" data-sub="${p.role}">${esc(sub(p))}</span>` : ''}</p></div>`;
  };
  const moves = motions.length > 1 ? `<div class="f1g-moves" role="group" aria-label="${esc(L(['Movement', '动作']))}">` + motions.map((x) =>
    `<button type="button" class="f1g-mv" data-motion="${esc(x.id)}" aria-pressed="${x.id === mo?.id}">${esc(pickL(lang, x.label, x.id))}</button>`).join('') + '</div>' : '<div></div>';
  const method = mo ? `<p class="f1g-method" id="f1g-method"><b>${esc(pickL(lang, mo.method))}</b> · ${esc(pickL(lang, mo.method_sub))}</p>` : '<p class="f1g-method" id="f1g-method"></p>';
  return `<figure class="f1g" id="fig1-teaser" aria-labelledby="f1g-cap-h"><div class="f1g-grid">${F1_PANELS.map(panel).join('')}</div>` +
    `<div class="f1g-ctl">${moves}${method}<button type="button" class="f1g-btn" id="f1g-play" aria-pressed="false">${esc(L(['Pause', '暂停']))}</button></div>` +
    `<figcaption class="f1g-cap"><b id="f1g-cap-h">${esc(L(F1_CAP.h))}</b> ${esc(L(F1_CAP.body))} <a href="${root}proposal/#data">${esc(L(['Data and Methods', '数据与方法']))}</a></figcaption></figure>`;
}

// ------------------------------------------------------------------ Figure 2: anatomical snapshots + stacked signals on one time axis
const F2_CAP: { h: L2; body: L2 } = {
  h: ['Figure 2. The simulated vastus lateralis through one recorded extension (seated knee extension, EMG-driven active FEM).', '图 2. 一次记录的伸膝过程中仿真股外侧肌的变化（坐姿伸膝，肌电驱动主动有限元）。'],
  body: ['Close-ups at the marked times share one camera and scale. Below, on the same time axis: the recorded knee angle, the vastus medialis EMG (a proxy for the unrecorded vastus lateralis) and the activation estimated from it, which drives the model. Click a snapshot or a marker to highlight the pair.',
    '标记时刻的特写使用相同视角与比例。下方在同一时间轴上给出：记录的膝角、股内侧肌肌电（未记录的股外侧肌的代理）以及由其估计、驱动模型的激活。点击特写或时间标记可高亮对应的一对。'],
};
/** roles follow the documented selection rule in figure2.json (t1 first frame, t2 half-rise of activation, t3 E25 representative frame, t4 most extended) */
const F2_ROLES: L2[] = [['flexed start', '屈膝起始'], ['activation rising', '激活上升'], ['near peak activation', '接近激活峰值'], ['most extended', '伸展最大']];
export function f2Frames(m: any): any[] { return m?.frames ?? m?.selected_frames ?? []; }
export function f2Signals(m: any) {
  const S = m?.signals ?? {}; const v = (x: any) => (Array.isArray(x) ? x : x?.values ?? []);
  const time = v(S.t_s); const e = S.emg_vm_bandpass ?? {}; const emg = v(e);
  return { time, knee: v(S.knee_deg), act: v(S.activation), emgT: emg.map((_: number, i: number) => (e.t0_s ?? 0) + i * (e.dt_s ?? 0.004)), emg };
}
export function figure2HTML(lang: 'en' | 'zh', m: any, root = './'): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]);
  const fr = f2Frames(m);
  const snap = (x: any, i: number) => {
    const img = (x.image ?? x.file ?? `t${i + 1}.webp`).replace(/^.*media\/figure2\//, '');
    return `<button type="button" class="f2-snap" data-t="${i + 1}" aria-pressed="false"><span class="f2-img plate"><img src="${root}media/figure2/${esc(img)}" width="${x.width ?? 800}" height="${x.height ?? 600}" loading="lazy" decoding="async" alt="${esc(L(['Simulated vastus lateralis at', '仿真股外侧肌，时刻']))} t${i + 1}"></span>` +
      `<span class="f2-lab"><b>t${i + 1}</b> ${f(x.t_cycle_s ?? x.t_s ?? x.time_s, 2)} s · θ = ${f(x.knee_deg, 1)}° · a = ${f(x.activation, 2)}</span>` +
      `<span class="f2-role">${esc(L(F2_ROLES[i] ?? ['', '']))}</span></button>`;
  };
  return `<figure class="f2" id="fig2-dyn" aria-labelledby="f2-cap-h"><div class="f2-media"><div class="f2-snaps" style="--n:${Math.max(fr.length, 1)}">${fr.map(snap).join('')}</div>` +
    `<div class="f2-plot" id="f2-plot">${figure2Plot(lang, m)}</div></div>` +
    `<figcaption class="f2-cap"><b id="f2-cap-h">${esc(L(F2_CAP.h))}</b> ${esc(L(F2_CAP.body))}</figcaption></figure>`;
}
/** stacked tracks, one time axis, markers t1…tn; all values from the manifest (no smoothing or rescaling beyond per-track axes) */
export function figure2Plot(lang: 'en' | 'zh', m: any): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]);
  const s = f2Signals(m); const fr = f2Frames(m); if (!s.time.length) return '';
  const W = 900, l = 118, r = 18, tp = 10, rh = 62, gap = 10, rows = s.emg.length ? 3 : 2, H = tp + rows * (rh + gap) + 26;
  const T0 = s.time[0], T1 = s.time[s.time.length - 1]; const x = (t: number) => l + ((t - T0) / (T1 - T0 || 1)) * (W - l - r);
  const track = (row: number, t: number[], v: number[], lo: number, hi: number, cls: string) => {
    const y0 = tp + row * (rh + gap); let d = ''; const step = Math.max(1, Math.floor(t.length / 1500));
    for (let i = 0; i < t.length; i += step) d += `${i ? 'L' : 'M'}${x(t[i]).toFixed(1)},${(y0 + rh - ((v[i] - lo) / (hi - lo || 1)) * rh).toFixed(1)}`;
    return `<path class="f2-l ${cls}" d="${d}"/>`;
  };
  const rowLab = (row: number, name: L2, unit: string, hi: string, lo: string) => { const y0 = tp + row * (rh + gap);
    return `<line class="f2-ax" x1="${l}" x2="${W - r}" y1="${y0 + rh}" y2="${y0 + rh}"/><text class="f2-tx f2-name" x="4" y="${y0 + 16}">${esc(L(name))}</text>` +
      `<text class="f2-tx f2-unit" x="4" y="${y0 + 32}">${esc(unit)}</text><text class="f2-tx f2-tick" x="${l - 6}" y="${y0 + 10}" text-anchor="end">${hi}</text><text class="f2-tx f2-tick" x="${l - 6}" y="${y0 + rh}" text-anchor="end">${lo}</text>`; };
  const kmin = Math.min(...s.knee), kmax = Math.max(...s.knee); const emax = s.emg.length ? Math.max(...s.emg.map(Math.abs)) : 1;
  let g = rowLab(0, ['Knee angle', '膝角'], '°', f(kmax, 0), f(kmin, 0)) + track(0, s.time, s.knee, kmin, kmax, 'f2-knee');
  let row = 1;
  if (s.emg.length) { g += rowLab(1, ['EMG (VM)', '肌电（股内侧肌）'], 'mV', f(emax, 2), f(-emax, 2)) + track(1, s.emgT, s.emg, -emax, emax, 'f2-emg'); row = 2; }
  g += rowLab(row, ['Activation (proxy)', '激活（代理）'], '0–1', '1', '0') + track(row, s.time, s.act, 0, 1, 'f2-act');
  const ia = s.act.indexOf(Math.max(...s.act)), ik = s.knee.indexOf(Math.min(...s.knee));
  const yA = tp + row * (rh + gap); const yK = tp;
  const pyA = yA + rh - s.act[ia] * rh;   // peak dot; the label sits clear of the curve and of the nearby snapshot marker
  g += `<circle class="f2-dot" cx="${x(s.time[ia]).toFixed(1)}" cy="${pyA.toFixed(1)}" r="3"/><text class="f2-tx f2-note" x="${Math.min(x(s.time[ia]) + 34, W - 160)}" y="${(pyA + 4).toFixed(1)}">${esc(L(['peak activation', '激活峰值']))} ${f(s.act[ia], 2)}</text>`;
  g += `<text class="f2-tx f2-note" x="${Math.min(x(s.time[ik]) + 6, W - 150)}" y="${yK + rh - 6}">${esc(L(['most extended', '伸展最大']))} ${f(s.knee[ik], 1)}°</text>`;
  fr.forEach((q: any, i: number) => { const t = q.t_cycle_s ?? q.t_s ?? q.time_s; if (typeof t !== 'number') return; const X = x(t).toFixed(1);
    g += `<g class="f2-mk" data-t="${i + 1}" tabindex="0" role="button" aria-label="t${i + 1}"><line x1="${X}" x2="${X}" y1="${tp - 4}" y2="${H - 22}"/><rect x="${(+X - 12).toFixed(1)}" y="${H - 20}" width="24" height="16" rx="3"/><text class="f2-tx" x="${X}" y="${H - 8}" text-anchor="middle">t${i + 1}</text></g>`; });
  g += `<text class="f2-tx f2-tick" x="${l - 18}" y="${H - 8}" text-anchor="end">0 s</text><text class="f2-tx f2-tick" x="${W - r}" y="${H - 26}" text-anchor="end">${f(T1 - T0, 2)} s</text>`;
  return `<svg class="f2-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(L(['Knee angle, vastus medialis EMG and activation proxy over the recorded extension; markers at the snapshot times', '记录的伸膝过程中膝角、股内侧肌肌电与激活代理；标记为特写时刻']))}" xmlns="http://www.w3.org/2000/svg">${g}<g class="f2-hover" visibility="hidden"><line class="f2-hl" y1="${tp}" y2="${H - 22}"/></g></svg><div class="f2-tip" id="f2-tip" hidden></div>`;
}
