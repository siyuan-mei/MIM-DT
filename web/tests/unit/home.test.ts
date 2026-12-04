// V5 research page: static first-paint text == runtime text from one derived result; method graph honesty; legacy routes.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { en, zh } from '../../src/locales/home';
import { LEGACY } from '../../src/home.legacy';
import { methodFigureHTML, methodData, METHOD_GRAPH, compactMethodHTML } from '../../src/method_fig';
import { figure1HTML, figure2HTML } from '../../src/figures';
import { ANSWERS } from '../../src/proposal_report';
import { solverFrame } from '../../src/paired_preview';

const html = readFileSync('index.html', 'utf8');
const f1 = JSON.parse(readFileSync('public/demo-data/figure1/figure1.json', 'utf8'));
const ev = JSON.parse(readFileSync('public/demo-data/evidence.json', 'utf8'));
const fmt = (x: number, d: number) => x.toFixed(d);
const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const P: Record<string, string> = { t: fmt(f1.time_s, 2), knee: fmt(f1.knee_deg, 1), a: fmt(f1.activation, 2), rms: fmt(f1.rigid_aligned_rms_mm, 1), med: fmt(med(f1.trace.rms_mm), 1),
  dmed: fmt(f1.native_diff_mm.median, 1), dmax: fmt(f1.native_diff_mm.max, 1), csa_on: fmt(f1.section.csa_cm2.active, 1), csa_off: fmt(f1.section.csa_cm2.passive, 1),
  th_on: fmt(f1.section.thickness_mm.active, 1), th_off: fmt(f1.section.thickness_mm.passive, 1), dmaxr: String(f1.diff_map.range_mm[1]) };
const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => P[k] ?? `{${k}}`);

describe('homepage Figure 2 (paired activation on/off)', () => {
  it('is the published paired anchor (frame 42, 16.487 mm) with identical pose arrays', () => {
    expect(f1.frame).toBe(42); expect(f1.rigid_aligned_rms_mm).toBeCloseTo(16.487, 3); expect(f1.knee_deg).toBeCloseTo(26.6, 1);
    expect(f1.trace.rms_mm.length).toBe(f1.trace.time_s.length); expect(Math.max(...f1.trace.rms_mm)).toBeCloseTo(f1.rigid_aligned_rms_mm, 3);
    expect(f1.camera.projection).toBe('orthographic'); expect(f1.diff_map.range_mm).toEqual([0, 50]);
    expect(f1.section.note).toMatch(/not the static 25 deg/);
  });
  it('static data-k text equals the runtime templates filled from figure1.json', () => {
    for (const m of html.matchAll(/data-k="([\w.]+)">(.*?)<\/(span|p|strong)>/g)) expect(m[2], m[1]).toBe(fill(en[m[1]]));
  });
  it('initial HTML: HSMR order with build-injected figures; paired movie inert; no heavy assets', () => {
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at('figure1')).toBeLessThan(at('figure2')); expect(at('figure2')).toBeLessThan(at('figure3')); expect(at('figure3')).toBeLessThan(at('results')); expect(at('results')).toBeLessThan(at('pm'));
    for (const k of ['F1', 'F2', 'MFIG']) expect(html).toMatch(new RegExp(`<!--${k}:start-->[\\s\\S]*<!--${k}:end-->`));
    expect(html).not.toMatch(/\.glb|_vl\.bin/); expect(html).toMatch(/<meta name="color-scheme" content="light dark"/); expect(html).not.toMatch(/class="lim"/);
  });
  it('gate and evidence numbers come from the same anchor', () => {
    expect(ev.peak.rms_mm).toBe(f1.rigid_aligned_rms_mm); expect(ev.gate.active.worst_element_J_at_peak).toBeGreaterThan(0);
    expect(ev.fullJ.sampling).toMatch(/every 2-th recorded output frame/);
  });
});

describe('Figure 1 (method graph)', () => {
  const f1d = methodData(f1, JSON.parse(readFileSync('public/demo-data/facts.json', 'utf8')), ev);
  const pub = methodFigureHTML('en', f1d, 'public'), rep = methodFigureHTML('en', f1d, 'report'), pubZh = methodFigureHTML('zh', f1d, 'public');
  it('four topic groups with Q labels in both languages; numbers from the published files', () => {
    for (const q of ['Q1', 'Q2', 'Q3', 'Q4']) { expect(pub).toContain(`<span class="mf-q">${q}</span>`); expect(pubZh).toContain(`<span class="mf-q">${q}</span>`); }
    expect(pubZh).toContain('个体化解剖重建'); expect(pubZh).toContain('多模态融合与运动驱动'); expect(pubZh).toContain('肌肉形变'); expect(pubZh).toContain('验证与泛化');
    expect(pub).toContain(`${f1.rigid_aligned_rms_mm.toFixed(1)} mm`); expect(pub).toContain(`${ev.promotion.n_admissible_frames} of ${ev.promotion.n_frames} frames`);
    expect((pub.match(/Cross-subject transfer/g) ?? []).length).toBe(1);        // labelled once
  });
  it('public variant names capabilities, the report keeps tools and the proposed lane', () => {
    for (const tool of ['MuscleMap', 'ArtiSynth', 'Mooney', 'Blemker', 'OpenCap']) { expect(pub, tool).not.toContain(tool); expect(pubZh, tool).not.toContain(tool); }
    for (const tool of ['MuscleMap', 'ArtiSynth', 'Blemker']) expect(rep, tool).toContain(tool);
    expect(pub).not.toMatch(/mf-prop/); expect((rep.match(/class="mf-n mf-n-p\d mf-prop"/g) ?? []).length).toBe(3);
  });
  it('honest edges: automatic segmentation never feeds the solver; the video never supplies EMG; proposed nodes are unconnected', () => {
    const E = METHOD_GRAPH.EDGES;
    expect(E.filter((e) => ['auto', 'cmp'].includes(e.a) && ['mesh', 'fem'].includes(e.b))).toEqual([]);
    expect(E.filter((e) => e.a === 'oc' && e.b !== 'fem')).toEqual([]); expect(E.find((e) => e.a === 'oc')!.kind).toBe('ext');
    expect(E.filter((e) => /^p\d$/.test(e.a) || /^p\d$/.test(e.b))).toEqual([]);
    expect(E.filter((e) => e.a === 'mri' && e.b === 'auto')[0].kind).toBe('eval');
  });
  it('every text element is HTML (wraps inside its node); labels and titles are marked for the size/containment checks', () => {
    expect(pub).not.toMatch(/<text/); expect((pub.match(/data-mf-label/g) ?? []).length).toBeGreaterThan(15); expect((pub.match(/data-mf="/g) ?? []).length).toBe(METHOD_GRAPH.NODES.length);
  });
});

describe('report answers', () => {
  it('four answers within the copy budget, each with implementation and evidence links at the audited commit', () => {
    const words = (s: string) => (s.replace(/\{[ef]:[^}]+\}/g, '0').match(/[A-Za-z0-9][\w.'’()/-]*/g) ?? []).length;
    const chars = (s: string) => s.replace(/\{[ef]:[^}]+\}/g, '0').replace(/\s/g, '').length;
    const en = ANSWERS.reduce((n, a) => n + words(a.io.en) + words(a.find.en) + words(a.lim.en), 0); const zh = ANSWERS.reduce((n, a) => n + chars(a.io.zh) + chars(a.find.zh) + chars(a.lim.zh), 0);
    expect(en).toBeGreaterThanOrEqual(300); expect(en).toBeLessThanOrEqual(450); expect(zh).toBeGreaterThanOrEqual(600); expect(zh).toBeLessThanOrEqual(900);
    for (const a of ANSWERS) {
      expect(a.impl.length).toBeGreaterThan(0); for (const [, h] of a.impl) expect(h).toMatch(/^https:\/\/github\.com\/siyuan-mei\/MIM-DT\/blob\/5a1505debcc9ff82ad21b722ea878161f3f8b2ed\//);
      expect(a.evid.some(([, h]) => /logs\/#E\d\d/.test(h))).toBe(true);
    }
  });
});

describe('homepage dictionaries and routes', () => {
  it('EN/ZH parity and no empty strings', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en)) { expect(en[k].length, k).toBeGreaterThan(0); expect(zh[k].length, k).toBeGreaterThan(0); }
  });
  it('legacy anchors land on an existing section id or the viewer page', () => {
    for (const [k, v] of Object.entries(LEGACY)) {
      if (v.startsWith('#')) expect(html, k).toMatch(new RegExp(`id="${v.slice(1)}"`));
      else expect(v, k).toMatch(/^(demo\/|logs\/|proposal\/)/);
    }
  });
});

describe('paired movie frame mapping', () => {
  it('one encoded frame per solver output frame (identity map); poster = peak frame; recorded vs encoded time', () => {
    const v = f1.video; expect(v.fps).toBe(50); expect(v.frames).toBe(110); expect(v.peak_frame).toBe(f1.frame); expect(v.frame_map).toMatch(/identity/);
    expect(v.encoded_duration_s).toBeCloseTo(2.2, 6); expect(v.recorded_time_s).toEqual([0, f1.trace.time_s[109]]); expect(f1.trace.time_s.length).toBe(110);
    expect(solverFrame(0, 50, 110)).toBe(0); expect(solverFrame(0.84, 50, 110)).toBe(42); expect(solverFrame(0.855, 50, 110)).toBe(42);
    expect(solverFrame(2.18, 50, 110)).toBe(109); expect(solverFrame(2.2, 50, 110)).toBe(109); expect(solverFrame(9, 50, 110)).toBe(109); expect(solverFrame(-1, 50, 110)).toBe(0);
    expect(html).toContain(`<source data-src="./demo-data/figure1/paired.mp4" type='video/mp4; codecs="avc1.640020"' /><source data-src="./demo-data/figure1/paired.webm" type='video/webm; codecs="vp9"' />`);
    expect(html).not.toMatch(/<source src="/);
    expect(html).not.toMatch(/<source src="[^"]*paired/);
  });
});

describe('homepage figures (final page)', () => {
  const j = (p: string) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
  const m1 = j('public/media/figure1/figure1_media.json'), m2 = j('public/media/figure2/figure2.json');
  it('Figure 1: four panels in two pairs, posters and intrinsic sizes, inert sources, bilingual labels', () => {
    const h = figure1HTML('en', m1); const z = figure1HTML('zh', m1);
    expect((h.match(/class="f1g-v"/g) ?? []).length).toBe(4); expect((h.match(/data-role="master"/g) ?? []).length).toBe(2);
    expect(h).not.toMatch(/<source src=/); expect((h.match(/poster="\.\/media\/figure1\//g) ?? []).length).toBe(4);
    expect(z).toContain('MRI 输入'); expect(z).toContain('肌肉形变');
    if (m1) for (const p of Object.values<any>(m1.panels ?? {})) { expect(p.width % 2).toBe(0); expect(p.height % 2).toBe(0); }
  });
  it('Figure 1 pairs share a frame schedule (same frame count and fps per pair)', () => {
    if (!m1) return; const P = m1.panels;
    expect(P.A.frame_count).toBe(P.B.frame_count); expect(P.A.fps).toBe(P.B.fps); expect(P.C.frame_count).toBe(P.D.frame_count); expect(P.C.fps).toBe(P.D.fps);
    expect(m1.pairs.A_B.pixel_check.pixels_outside_predicted_labels_differing).toBe(0); expect(m1.panels.B.file).toMatch(/automatic-segmentation/);
    for (const mo of m1.motions ?? []) { expect(m1.pairs.C_D[mo.id].timestamps_identical).toBe(true); expect(mo.full_anatomy.width).toBe(mo.muscle_closeup.width); }
  });
  it('Figure 2: labels are generated from the manifest values; no QC-failed frame is selected', () => {
    if (!m2) return; const h = figure2HTML('en', m2); const fr = m2.frames ?? m2.selected_frames;
    for (const x of fr) { expect(h).toContain(`θ = ${x.knee_deg.toFixed(1)}°`); expect([20, 21, 22, 103, 104]).not.toContain(x.index); }
  });
  it('Figure 3 (compact): only what runs — no automatic segmentation branch into the solver', () => {
    const c = compactMethodHTML('en', methodData(f1, {}, ev)); expect(c).toContain('expert reference labels'); expect(c).not.toMatch(/MuscleMap|Automatic segmentation/);
    const E = METHOD_GRAPH.C_EDGES; expect(E.map((e) => `${e.a}>${e.b}`)).toEqual(['mri>seg', 'seg>geo', 'geo>fem', 'q>fem', 'a>fem', 'fem>out']);
  });
});

