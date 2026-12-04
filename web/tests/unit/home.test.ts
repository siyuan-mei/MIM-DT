// V5 research page: static first-paint text == runtime text from one derived result; method graph honesty; legacy routes.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { en, zh } from '../../src/locales/home';
import { LEGACY } from '../../src/home.legacy';
import { methodFigureHTML, methodData, METHOD_GRAPH } from '../../src/method_fig';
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
  it('static caption and labels equal the runtime templates filled from figure1.json', () => {
    const cap = html.match(/<span id="f1-cap-body">([^<]*)<\/span>/)![1];
    expect(cap).toBe(fill(en['f1.cap']));
    for (const m of html.matchAll(/data-k="([\w.]+)">(.*?)<\/(span|p|strong)>/g)) expect(m[2], m[1]).toBe(fill(en[m[1]]));
  });
  it('initial HTML holds the paired figure (no JS needed) with reserved dimensions; the method figure comes first', () => {
    for (const k of ['active', 'passive', 'diff', 'locator']) expect(html).toMatch(new RegExp(`src="./demo-data/figure1/${k}.webp" width="\\d+" height="\\d+"`));
    expect(html).not.toMatch(/rel="preload" as="image"/);                        // V5: the paired render is Figure 2, no priority preload
    expect(html.indexOf('id="method"')).toBeLessThan(html.indexOf('id="paired"'));
    expect(html).toMatch(/<!--MFIG:start-->[\s\S]*<!--MFIG:end-->/);           // replaced by the build with methodFigureHTML (vite.config.ts)
    expect(html).not.toMatch(/\.glb|_vl\.bin/); expect(html).toMatch(/<meta name="color-scheme" content="light dark"/);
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
    expect(html).not.toMatch(/<source src="[^"]*paired/);
  });
});

