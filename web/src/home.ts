import './site.css';
import { initI18n, mountSwitch, onLang, t, setLang, getLang } from './i18n';
import { DATA, el, fmt, getJSON } from './data';
import { webglAvailable } from './viewer';
import { Twin } from './twin';
import { Lab } from './lab';
import { MriInspector } from './mri';

const $ = (id: string) => document.getElementById(id)!;
let F: any = {}; let P: any = null; let build: any = null; let twin: Twin | null = null; let mri1: MriInspector | null = null;

// Legacy (V1) anchors and pages keep working.
const LEGACY: Record<string, string> = { '#demo': '#s0', '#anatomy': '#s1', '#motion': '#s2', '#deformation': '#s3', '#lab': '#s3', '#validation': '#s4', '#results': '#s4',
  '#planning': '#s5', '#overview': 'docs/#overview', '#mri': '#s1', '#findings': 'docs/#findings', '#limitations': 'docs/#limitations', '#repro': 'docs/#repro' };
if (LEGACY[location.hash]) { const g = LEGACY[location.hash]; if (g.startsWith('#')) history.replaceState(null, '', g); else location.replace(g); }

// evidence classes (single, consistent vocabulary)
const EV: Record<string, string> = { done: 'ev.done', unval: 'ev.unval', blocked: 'ev.blocked', planned: 'ev.planned' };
const ev = (k: keyof typeof EV) => el('span', { class: `evb ev-${k}` }, t(EV[k]));
const ROLE: Record<string, string> = { observed: 'obs', inferred: 'inf', simulated: 'sim', validated: 'val' };

/** pipeline diagram: steps [labelKey, role, vars?] joined by arrows; '|' starts a new lane */
function pipe(steps: ([string, string, Record<string, string | number>?] | '|')[], lanes = false) {
  const box = el('div', { class: lanes ? 'pipe-lanes' : 'pipe-row' }); let lane = el('div', { class: 'lane' }); box.append(lane);
  steps.forEach((s, i) => {
    if (s === '|') { lane = el('div', { class: 'lane' }); box.append(lane); return; }
    const [k, r, v] = s; const prev = steps[i - 1];
    if (prev && prev !== '|') lane.append(el('span', { class: 'pa' }, '→'));
    lane.append(el('span', { class: `ps ${r}` }, t(k, v)));
  });
  return box;
}

function table(head: string[], rows: (string | HTMLElement)[][], cls = 'data') {
  return el('div', { class: 'table-wrap' }, el('table', { class: cls }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))))));
}

function gapPanel(rows: [string, string, string, string][]) {
  return el('div', { class: 'gap-panel' }, el('h3', {}, t('common.gap')),
    table([t('gap.missing'), t('gap.cause'), t('gap.solution'), t('gap.accept')], rows.map((r) => r.map((k) => t(k)))));
}

// ------------------------------------------------------------------ section 0
function s0() {
  $('hero-status').replaceChildren(el('span', {}, t('hdr.status')), ' ',
    el('span', { class: 'chip meas' }, t('prov.measured') + ': MRI'), el('span', { class: 'chip cross' }, t('prov.cross') + ': ' + t('s0.motion_emg')),
    el('span', { class: 'chip sim' }, t('prov.simulated') + ': ' + t('s0.deformation')));
  const panels: [string, string, string, string, Record<string, string | number> | undefined, boolean, boolean][] = [
    ['panel_a_mri.png', 'teaser.a', 'teaser.a.sub', 'observed', undefined, false, false],
    ['panel_b_anatomy.png', 'teaser.b', 'teaser.b.sub', 'inferred', { dice: fmt(F.dice_mean, 3) }, false, true],
    ['panel_c_functional.png', 'teaser.c', 'teaser.c.sub', 'inferred', undefined, false, true],
    ['panel_d_motion.png', 'teaser.d', 'teaser.d.sub', 'observed', undefined, true, false],
    ['panel_e_emg.png', 'teaser.e', 'teaser.e.sub', 'observed', undefined, true, false],
    ['panel_f_fem.png', 'teaser.f', 'teaser.f.sub', 'simulated', { a: F.a1, force: fmt(F.f1, 0), dv: fmt(F.dv_max_pct, 2) }, false, false]];
  $('teaser-grid').replaceChildren(...panels.map(([img, tk, sk, role, vars, cross, val], i) =>
    el('figure', { class: `tp role-${ROLE[role]}` }, el('div', { class: 'tp-img' }, el('img', { src: `${DATA}teaser/${img}`, alt: t(tk), loading: 'eager' })),
      el('figcaption', {}, el('span', { class: 'tp-l' }, String.fromCharCode(97 + i)), el('strong', {}, t(tk)), el('br'),
        el('span', { class: `tp-role ${ROLE[role]}` }, t(`role.${role}`)), cross ? el('span', { class: 'tp-role cross' }, t('role.cross')) : '',
        val ? el('span', { class: 'tp-role val' }, '✓ ' + t('role.validated')) : '', el('br'), el('span', { class: 'small muted' }, t(sk, vars))))));
  $('role-legend').replaceChildren(...['observed', 'inferred', 'simulated', 'validated'].map((r) => el('span', { class: `rl ${ROLE[r]}` }, t(`role.${r}`))),
    el('span', { class: 'rl cross' }, t('role.cross')), el('span', { class: 'small muted' }, ' ' + t('teaser.caption.short')));
}

// ------------------------------------------------------------------ section 1 (RQ1)
function s1() {
  if (!mri1) {
    const box = el('div', { class: 's1-mri' }); mri1 = new MriInspector(box, () => twin?.info ?? {});
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); mri1!.load().catch((er) => box.append(el('p', { class: 'warn' }, t('err.mri', { e: String(er) })))); } }, { rootMargin: '400px' });
    io.observe(box); (s1 as any).box = box;
  } else mri1.renderText();
  $('s1-vis').replaceChildren((s1 as any).box,
    el('figure', { class: 'fig' }, el('img', { src: DATA + 'figures/render_predicted_vs_reference.png', alt: t('s1.fig.recon'), loading: 'lazy' }), el('figcaption', {}, t('s1.fig.recon'))),
    table([t('s1.repr.h1'), t('s1.repr.h2'), t('s1.repr.h3')], [[t('s1.repr.pred'), t('s1.repr.pred.src'), t('s1.repr.pred.use')], [t('s1.repr.ref'), t('s1.repr.ref.src'), t('s1.repr.ref.use')],
      [t('s1.repr.hyb'), t('s1.repr.hyb.src'), t('s1.repr.hyb.use')], [t('s1.repr.tpl'), t('s1.repr.tpl.src'), t('s1.repr.tpl.use')]], 'data compact'));
  $('s1-diagram').replaceChildren(pipe([['s1.p.mri', 'obs'], ['s1.p.reorient', 'inf'], ['s1.p.seg', 'inf'], ['s1.p.surf', 'inf'], ['s1.p.qa', 'val'], '|',
    ['s1.p.ref', 'ref'], ['s1.p.surf', 'inf'], ['s1.p.reg', 'inf'], ['s1.p.func', 'inf']], true),
    el('p', { class: 'why' }, el('b', {}, t('common.why') + ' '), t('s1.why')), el('p', { class: 'why' }, el('b', {}, t('common.whynot') + ' '), t('s1.whynot')));
  const m = (k: string, v: string, e: keyof typeof EV) => [t(k), v, ev(e)];
  $('s1-metrics').replaceChildren(table([t('common.metric'), t('common.value'), t('common.class')], [
    m('s1.m.cov', t('s1.m.cov.v', { n: F.n_scored, r: F.n_ref_meshes, p: F.n_pred_meshes }), 'done'),
    m('s1.m.dice', `${fmt(F.dice_mean, 3)} / ${fmt(F.dice_median, 3)}`, 'done'), m('s1.m.vl', `${fmt(F.dice_vl, 3)} · HD95 ${fmt(F.hd95_vl, 1)} mm`, 'done'),
    m('s1.m.hd', `${fmt(F.hd95_median, 1)} mm`, 'done'), m('s1.m.rob', `${fmt(F.dice_mean, 3)} → ${fmt(F.dice_lowres, 3)} (ρ = ${fmt(F.rho, 2)})`, 'done'),
    m('s1.m.self', fmt(F.ref_self_dice, 3), 'done'), m('s1.m.mesh', t('s1.m.mesh.v', { d: fmt(F.stl_median, 2) }), 'unval'),
    m('s1.m.lm', `HJC ${fmt(F.hjc, 1)} · ${t('s1.knee')} ${fmt(F.knee_err, 1)} · ${t('s1.ankle')} ${fmt(F.ankle_err, 1)} mm`, 'done'),
    m('s1.m.v0', `${fmt(F.seg0_dice, 2)} → ${fmt(F.dice_mean, 2)}`, 'done')], 'data compact'));
  $('s1-gap').replaceChildren(gapPanel([['s1.g1.m', 's1.g1.c', 's1.g1.s', 's1.g1.a'], ['s1.g2.m', 's1.g2.c', 's1.g2.s', 's1.g2.a'], ['s1.g3.m', 's1.g3.c', 's1.g3.s', 's1.g3.a']]));
}

// ------------------------------------------------------------------ section 2 (RQ2)
function s2() {
  $('s2-diagram').replaceChildren(pipe([['s2.p.video', 'cross'], ['s2.p.markers', 'obs'], ['s2.p.ik', 'inf'], ['s2.p.q', 'inf'], '|',
    ['s2.p.mri', 'obs'], ['s2.p.func', 'inf'], ['s2.p.T', 'inf'], ['s2.p.mtu', 'inf'], '|',
    ['s2.p.emg', 'cross'], ['s2.p.exc', 'inf'], ['s2.p.act', 'inf'], ['s2.p.force', 'off'], '|',
    ['s2.p.q2', 'inf'], ['s2.p.geo', 'sim'], ['s2.p.fem', 'sim'], ['s2.p.dyn', 'off']], true));
  const rows: [string, string][] = [['s2.d.coord', 's2.d.coord.v'], ['s2.d.corr', 's2.d.corr.v'], ['s2.d.sync', 's2.d.sync.v'], ['s2.d.emd', 's2.d.emd.v'],
    ['s2.d.map', 's2.d.map.v'], ['s2.d.pre', 's2.d.pre.v'], ['s2.d.act', 's2.d.act.v'], ['s2.d.mtu', 's2.d.mtu.v']];
  $('s2-details').replaceChildren(el('h3', {}, t('s2.details')), el('table', { class: 'kv eng' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, t(k)), el('td', { html: t(v) })))));
  const m = (k: string, v: string, e: keyof typeof EV) => [t(k), v, ev(e)];
  $('s2-metrics').replaceChildren(el('h3', {}, t('common.evidence')), table([t('common.metric'), t('common.value'), t('common.class')], [
    m('s2.m.tps', `${fmt(F.tps_min, 2)}–${fmt(F.tps_max, 2)} mm`, 'done'), m('s2.m.lm', `${fmt(F.hjc, 1)} / ${fmt(F.knee_err, 1)} / ${fmt(F.ankle_err, 1)} mm`, 'done'),
    m('s2.m.pose', `${fmt(F.tib_resid_mm, 1)} mm / ${fmt(F.tib_resid_deg, 1)}°`, 'done'), m('s2.m.ik', `≤ ${fmt(F.ik_max, 2)}° (${F.ik_frames})`, 'unval'),
    m('s2.m.sync', t('s2.m.sync.v'), 'blocked'), m('s2.m.mtu', `${fmt(F.l0, 0)} → ${fmt(F.l90, 0)} mm`, 'unval'),
    m('s2.m.emg', t('s2.m.emg.v', { m: fmt(F.mains_vm, 0), r: fmt(F.emg_r, 2) }), 'unval'), m('s2.m.moment', t('s2.m.moment.v'), 'blocked')], 'data compact'));
  $('s2-gap').replaceChildren(gapPanel([['s2.g1.m', 's2.g1.c', 's2.g1.s', 's2.g1.a'], ['s2.g2.m', 's2.g2.c', 's2.g2.s', 's2.g2.a'], ['s2.g3.m', 's2.g3.c', 's2.g3.s', 's2.g3.a']]));
}

// ------------------------------------------------------------------ section 3 (RQ3)
function s3() {
  $('s3-diagram').replaceChildren(pipe([['s3.p.surf', 'inf'], ['s3.p.tet', 'inf'], ['s3.p.fib', 'inf'], ['s3.p.bc', 'inf'], ['s3.p.mat', 'inf'], ['s3.p.solve', 'sim'], '|',
    ['s3.p.surf', 'inf'], ['s3.p.lbs', 'sim'], ['s3.p.vol', 'sim']], true));
  const fam = [['s3.f.skel', 's3.f.skel.c', 's3.f.skel.d', 's3.f.skel.s'], ['s3.f.blend', 's3.f.blend.c', 's3.f.blend.d', 's3.f.blend.s'],
    ['s3.f.geo', 's3.f.geo.c', 's3.f.geo.d', 's3.f.geo.s'], ['s3.f.fem', 's3.f.fem.c', 's3.f.fem.d', 's3.f.fem.s'], ['s3.f.nn', 's3.f.nn.c', 's3.f.nn.d', 's3.f.nn.s']];
  $('s3-families').replaceChildren(el('h3', {}, t('s3.families')), table([t('s3.f.h1'), t('s3.f.h2'), t('s3.f.h3'), t('s3.f.h4')], fam.map((r) => r.map((k) => t(k)))));
  const m = (k: string, v: string, e: keyof typeof EV) => [t(k), v, ev(e)];
  $('s3-metrics').replaceChildren(table([t('common.metric'), t('common.value'), t('common.class')], [
    m('s3.m.beam', `≤ ${fmt(F.beam_err_pct, 1)} %`, 'done'), m('s3.m.force', `${fmt(F.f0, 0)} → ${fmt(F.f1, 0)} N (a ${F.a0} → ${F.a1})`, 'unval'),
    m('s3.m.vol', `≤ ${fmt(F.dv_max_pct, 2)} %`, 'unval'), m('s3.m.passive', `${fmt(F.passive_30, 0)} → ${fmt(F.passive_90, 0)} N (30° → 90°)`, 'unval'),
    m('s3.m.ab', `${fmt(F.ab_rms_10, 1)} → ${fmt(F.ab_rms_90, 1)} mm (10° → 90°)`, 'unval'), m('s3.m.geo', t('s3.m.geo.v'), 'unval'),
    m('s3.m.fail', (F.failed_runs ?? []).join(', '), 'blocked'), m('s3.m.vivo', t('s3.m.vivo.v'), 'blocked')], 'data compact'));
  $('s3-settings').replaceChildren(table([t('s3.s.h1'), t('s3.s.h2')], [['s3.s.struct', 's3.s.struct.v'], ['s3.s.mesh', 's3.s.mesh.v'], ['s3.s.bc', 's3.s.bc.v'], ['s3.s.act', 's3.s.act.v'],
    ['s3.s.mat', 's3.s.mat.v'], ['s3.s.fib', 's3.s.fib.v'], ['s3.s.solver', 's3.s.solver.v'], ['s3.s.contact', 's3.s.contact.v'], ['s3.s.rt', 's3.s.rt.v']].map(([a, b]) => [t(a), t(b)]), 'data compact'));
  $('s3-gap').replaceChildren(gapPanel([['s3.g1.m', 's3.g1.c', 's3.g1.s', 's3.g1.a'], ['s3.g2.m', 's3.g2.c', 's3.g2.s', 's3.g2.a'], ['s3.g3.m', 's3.g3.c', 's3.g3.s', 's3.g3.a']]),
    el('h3', {}, t('s3.nolabels')), table([t('s3.n.h1'), t('s3.n.h2'), t('s3.n.h3')], [['s3.n.phys', 's3.n.phys.d', 's3.n.phys.s'], ['s3.n.psl', 's3.n.psl.d', 's3.n.psl.s'],
      ['s3.n.weak', 's3.n.weak.d', 's3.n.weak.s'], ['s3.n.val', 's3.n.val.d', 's3.n.val.s']].map((r) => r.map((k) => t(k)))));
}

// ------------------------------------------------------------------ section 4 (RQ4)
function s4() {
  $('s4-classes').replaceChildren(...(['done', 'unval', 'blocked', 'planned'] as const).map((k) => ev(k)), el('span', { class: 'small muted' }, ' ' + t('s4.n')));
  const rows = [['s4.c.anat', 's4.c.anat.w', 's4.c.anat.r', 's4.c.anat.m', `Dice ${fmt(F.dice_mean, 3)}; HD95 ${fmt(F.hd95_median, 1)} mm; HJC ${fmt(F.hjc, 1)} mm`, 's4.t.ref', 's4.c.anat.u'],
    ['s4.c.kin', 's4.c.kin.w', 's4.c.kin.r', 's4.c.kin.m', `≤ ${fmt(F.ik_max, 2)}°`, 's4.t.internal', 's4.c.kin.u'],
    ['s4.c.def', 's4.c.def.w', 's4.c.def.r', 's4.c.def.m', `${fmt(F.beam_err_pct, 1)} %; ΔV ≤ ${fmt(F.dv_max_pct, 2)} %`, 's4.t.num', 's4.c.def.u'],
    ['s4.c.phys', 's4.c.phys.w', 's4.c.phys.r', 's4.c.phys.m', `r = ${fmt(F.emg_r, 2)}`, 's4.t.internal', 's4.c.phys.u'],
    ['s4.c.gen', 's4.c.gen.w', 's4.c.gen.r', 's4.c.gen.m', '—', 's4.t.none', 's4.c.gen.u']];
  $('s4-matrix').replaceChildren(table([t('s4.h.cat'), t('s4.h.what'), t('s4.h.ref'), t('s4.h.metric'), t('s4.h.result'), t('s4.h.type'), t('s4.h.unval')],
    rows.map(([a, b, c, d, e, f, g]) => [el('b', {}, t(a)), t(b), t(c), t(d), e, t(f), t(g)])));
  $('s4-plot').replaceChildren(el('img', { src: DATA + 'figures/seg_dice_per_structure.png', alt: t('s4.plot'), loading: 'lazy' }), el('figcaption', {}, t('s4.plot')));
  $('s4-missing').replaceChildren(el('h3', {}, t('s4.missing')), el('div', { class: 'chains' }, ...[1, 2, 3, 4, 5, 6].map((i) => el('div', { class: 'chain' },
    el('span', { class: 'c1' }, t(`s4.x${i}.m`)), el('span', { class: 'ca' }, '→'), el('span', { class: 'c2' }, t(`s4.x${i}.c`)), el('span', { class: 'ca' }, '→'),
    el('span', { class: 'c3' }, t(`s4.x${i}.e`)), el('span', { class: 'ca' }, '→'), el('span', { class: 'c4' }, t(`s4.x${i}.a`))))));
  const pv: [string, string, string][] = [['mri', 'prov.measured', 'meas'], ['lab', 'prov.reference', 'ref'], ['mesh', 'prov.image', 'img'], ['tpl', 'prov.atlas', 'inf'],
    ['mot', 'prov.cross', 'cross'], ['emg', 'prov.cross', 'cross'], ['mat', 'prov.unvalidated', 'unval'], ['fem', 'prov.simulated', 'sim']];
  $('s4-prov').replaceChildren(el('details', { class: 'settings' }, el('summary', {}, t('pv.title')), table([t('pv.item'), t('pv.origin'), t('pv.label'), t('pv.licence')],
    pv.map(([k, lab, c]) => [t(`pv.${k}`), t(`pv.${k}.o`), el('span', { class: `chip ${c}` }, t(lab)), t(`pv.${k}.l`)]))));
}

// ------------------------------------------------------------------ section 5 (project management)
function s5() {
  if (!P) { $('s5-root').replaceChildren(el('p', { class: 'muted' }, '—')); return; }
  const L = P.levels; const A = P.assumptions; const ps = A.per_subject; const poc = P.poc;
  const k = (x: number) => `${Math.round(x / 1000)}k`;
  // A · data and annotation
  const tA = table([t('s5.a.h'), t('s5.cur'), t('s5.pilot', { n: L.L2.subjects }), t('s5.multi', { n: L.L3.subjects })], [
    [t('s5.a.part'), t('s5.a.part.cur'), String(L.L2.subjects), String(L.L3.subjects)],
    [t('s5.a.mri'), '1 (7 series)', String(L.L2.subjects * (ps.mri_exams + ps.multi_pose_mri_exams)), String(L.L3.subjects * (ps.mri_exams + ps.multi_pose_mri_exams))],
    [t('s5.a.trials'), t('s5.a.trials.cur'), String(L.L2.subjects * ps.trials), String(L.L3.subjects * ps.trials)],
    [t('s5.a.cams'), t('s5.a.cams.cur'), `${ps.cameras} · ${ps.emg_channels} @ ${ps.emg_fs / 1000} kHz`, `${ps.cameras} · ${ps.emg_channels} @ ${ps.emg_fs / 1000} kHz`],
    [t('s5.a.dyn'), t('s5.none'), t('s5.a.dyn.v', { u: L.L2.subjects * ps.ultrasound_clips, d: L.L2.subjects * ps.dynamometer_trials }), t('s5.a.dyn.v', { u: L.L3.subjects * ps.ultrasound_clips, d: L.L3.subjects * ps.dynamometer_trials })],
    [t('s5.a.raw'), '≈ 0.6 GB', `${fmt(L.L2.storage_GB.raw_total, 0)} GB`, `${fmt(L.L3.storage_GB.raw_total, 0)} GB`],
    [t('s5.a.proc'), '≈ 4 GB', `${fmt(L.L2.storage_GB.processed + L.L2.storage_GB.simulation_checkpoints, 0)} GB`, `${fmt(L.L3.storage_GB.processed + L.L3.storage_GB.simulation_checkpoints, 0)} GB`],
    [t('s5.a.ann'), t('s5.a.ann.cur'), `${fmt(L.L2.annotation_h.model_assisted, 0)} (${fmt(L.L2.annotation_h.manual, 0)}) + ${fmt(L.L2.annotation_h.expert_review, 0)}`,
      `${fmt(L.L3.annotation_h.model_assisted, 0)} (${fmt(L.L3.annotation_h.manual, 0)}) + ${fmt(L.L3.annotation_h.expert_review, 0)}`]]);
  // B · PoC Gantt
  const W = 1100, lab = 330, wk = poc.weeks, sx = (W - lab - 60) / wk, rh = 28; const cp = new Set(poc.critical_path);
  const g = [`<svg viewBox="0 0 ${W} ${poc.wps.length * rh + 34}" role="img" aria-label="Gantt">`];
  for (let w = 0; w <= wk; w += 2) g.push(`<line x1="${lab + w * sx}" x2="${lab + w * sx}" y1="0" y2="${poc.wps.length * rh}" class="gl"/><text x="${lab + w * sx}" y="${poc.wps.length * rh + 16}" class="gt" text-anchor="middle">${t('s5.w')}${w}</text>`);
  poc.wps.forEach((w: any, i: number) => {
    g.push(`<text x="0" y="${i * rh + 18}" class="gn">${w[0]} · ${t('poc.' + w[0])}</text>`);
    g.push(`<rect x="${lab + (w[3] - 1) * sx}" y="${i * rh + 6}" width="${(w[4] - w[3] + 1) * sx}" height="${rh - 12}" rx="3" class="${cp.has(w[0]) ? 'gb cp' : 'gb'}${w[0] === 'P4' ? ' ext' : ''}"/>`);
    g.push(`<text x="${lab + w[4] * sx + 6}" y="${i * rh + 18}" class="gt">◆ ${t('poc.' + w[0] + '.acc')}</text>`);
  });
  g.push(`<text x="${W - 4}" y="${poc.wps.length * rh + 30}" class="gt" text-anchor="end">■ ${t('pm.cp')} · ▨ ${t('s5.ext')}</text></svg>`);
  const gantt = el('div', { class: 'gantt' }); gantt.innerHTML = g.join('');
  // C · human & compute
  const pw = poc.person_weeks as Record<string, number>;
  const tC = table([t('s5.c.h'), t('s5.c.poc'), 'L2', 'L3'], [
    ...Object.entries(pw).map(([role, v], i) => [t(`role.r${i}`), `${fmt(v, 1)} ${t('s5.pw')}`, `${fmt(A.roles[i][1], 1)} ${t('s5.fm')}`, `${fmt(A.roles[i][2], 1)} ${t('s5.fm')}`]),
    [t('s5.c.gpu'), `${fmt(poc.compute.gpu_h_segmentation_and_optional_tests, 0)} h`, `${fmt(L.L2.compute.gpu_h_segmentation, 1)} h`, `${fmt(L.L3.compute.gpu_h_segmentation, 1)} h`],
    [t('s5.c.cpu'), `${fmt(poc.compute.cpu_core_h_fem_states, 0)}`, `${fmt(L.L2.compute.cpu_core_h_fem, 0)}`, `${fmt(L.L3.compute.cpu_core_h_fem, 0)}`],
    [t('s5.c.sur'), t('s5.c.sur.poc'), `${L.L2.compute.gpu_h_future_surrogate} h`, `${L.L3.compute.gpu_h_future_surrogate} h`],
    [t('s5.c.online'), t('s5.c.online.v'), t('s5.c.online.v'), t('s5.c.online.v')]]);
  // D · budget (k€, low / expected / high)
  const b = (o: any, key: string) => `${k(o.low[key])} / ${k(o.expected[key])} / ${k(o.high[key])}`;
  const pb = poc.budget_EUR;
  const direct = (o: any, s: string) => o[s].pilot_acquisition_direct + o[s].annotation_expert_direct + o[s].compute_direct;
  const tD = table([t('s5.d.h'), t('s5.c.poc'), 'L2', 'L3'], [
    [t('s5.d.direct'), `${k(direct(pb, 'low'))} / ${k(direct(pb, 'expected'))} / ${k(direct(pb, 'high'))}`, b(L.L2.budget_EUR, 'direct_expenses_subtotal'), b(L.L3.budget_EUR, 'direct_expenses_subtotal')],
    [t('s5.d.pers'), b(pb, 'personnel_internal'), b(L.L2.budget_EUR, 'internal_personnel_effort'), b(L.L3.budget_EUR, 'internal_personnel_effort')],
    [t('s5.d.cont'), b(pb, 'contingency_15pct'), b(L.L2.budget_EUR, 'contingency_15pct'), b(L.L3.budget_EUR, 'contingency_15pct')],
    [el('b', {}, t('s5.d.total')), el('b', {}, b(pb, 'total')), el('b', {}, b(L.L2.budget_EUR, 'total')), el('b', {}, b(L.L3.budget_EUR, 'total'))],
    [t('s5.d.inkind'), t('s5.d.inkind.v'), t('s5.d.inkind.v'), t('s5.d.inkind.v')]]);
  $('s5-root').replaceChildren(
    el('h3', {}, 'A · ' + t('s5.a')), tA, el('p', { class: 'small muted' }, t('s5.a.note')),
    el('h3', {}, 'B · ' + t('s5.b', { w: wk })), gantt, el('p', { class: 'small muted' }, t('s5.b.note')),
    el('div', { class: 'pm-grid' }, el('div', {}, el('h3', {}, 'C · ' + t('s5.c')), tC), el('div', {}, el('h3', {}, 'D · ' + t('s5.d')), tD, el('p', { class: 'small muted' }, t('s5.d.note')))),
    el('p', { class: 'bottleneck' }, t('pm.bottleneck')),
    el('p', {}, el('a', { href: 'proposal/#r7' }, t('s5.link.proposal') + ' →'), ' · ', el('a', { href: 'https://github.com/siyuan-mei/MIM-DT/blob/main/docs/project_management.md' }, t('pm.details') + ' →')));
}

function footer() {
  const b = build ? t('foot.build', { commit: String(build.commit).slice(0, 7), time: build.build_time }) : '';
  $('foot-root').replaceChildren(el('p', {}, t('foot.licence')), el('p', { class: 'small muted' }, t('foot.data')),
    el('p', { class: 'small muted' }, el('a', { href: 'proposal/' }, t('nav.proposal')), ' · ', el('a', { href: 'docs/' }, t('nav.docs')), ' · ',
      el('a', { href: 'https://github.com/siyuan-mei/MIM-DT' }, 'GitHub'), b ? ' · ' + b : ''));
}

function renderStatic() { s0(); s1(); s2(); s3(); s4(); s5(); footer(); }

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  try { F = await getJSON('facts.json'); } catch (e) { $('teaser-grid').replaceChildren(el('p', { class: 'warn' }, t('err.load', { e: String(e) }))); }
  try { P = await getJSON('planning.json'); } catch { P = null; }
  try { build = await getJSON('build-info.json'); } catch { build = null; }
  renderStatic(); onLang(renderStatic);
  const hooks: any = { setLang, getLang }; (window as any).__mimdt = hooks;
  if (!webglAvailable()) {
    $('twin-root').replaceChildren(el('p', { class: 'warn' }, t('demo.webgl', { reason: 'WebGL' })), el('img', { src: DATA + 'figures/render_motion.png', class: 'fallback', alt: '' }));
    $('lab-root').replaceChildren(el('img', { src: DATA + 'figures/render_deformation.png', class: 'fallback', alt: '' }));
    return;
  }
  try { twin = new Twin($('twin-root'), { signalsRoot: $('s2-signals') }); hooks.twin = twin; await twin.load(); hooks.twinReady = true; }
  catch (e) { $('twin-root').replaceChildren(el('p', { class: 'warn' }, t('demo.webgl', { reason: String(e) })), el('img', { src: DATA + 'figures/render_motion.png', class: 'fallback', alt: '' })); }
  const lab = new Lab($('lab-root')); hooks.lab = lab;
  const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { io.disconnect(); lab.load().then(() => (hooks.labReady = true)).catch((e) => $('lab-root').append(el('p', { class: 'warn' }, t('err.lab', { e: String(e) })))); } }, { rootMargin: '300px' });
  io.observe($('lab-root'));
}

main();
