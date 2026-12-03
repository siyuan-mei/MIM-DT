// V4 research page: static first-paint text == runtime text from one derived result; method figure honesty; legacy routes.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { en, zh } from '../../src/locales/home';
import { LEGACY } from '../../src/home.legacy';
import { methodFigure } from '../../src/method_fig';

const html = readFileSync('index.html', 'utf8');
const f1 = JSON.parse(readFileSync('public/demo-data/figure1/figure1.json', 'utf8'));
const ev = JSON.parse(readFileSync('public/demo-data/evidence.json', 'utf8'));
const fmt = (x: number, d: number) => x.toFixed(d);
const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const P: Record<string, string> = { t: fmt(f1.time_s, 2), knee: fmt(f1.knee_deg, 1), a: fmt(f1.activation, 2), rms: fmt(f1.rigid_aligned_rms_mm, 1), med: fmt(med(f1.trace.rms_mm), 1),
  dmed: fmt(f1.native_diff_mm.median, 1), dmax: fmt(f1.native_diff_mm.max, 1), csa_on: fmt(f1.section.csa_cm2.active, 1), csa_off: fmt(f1.section.csa_cm2.passive, 1),
  th_on: fmt(f1.section.thickness_mm.active, 1), th_off: fmt(f1.section.thickness_mm.passive, 1), dmaxr: String(f1.diff_map.range_mm[1]) };
const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => P[k] ?? `{${k}}`);

describe('homepage Figure 1', () => {
  it('is the published paired anchor (frame 42, 16.487 mm) with identical pose arrays', () => {
    expect(f1.frame).toBe(42); expect(f1.rigid_aligned_rms_mm).toBeCloseTo(16.487, 3); expect(f1.knee_deg).toBeCloseTo(26.6, 1);
    expect(f1.trace.rms_mm.length).toBe(f1.trace.time_s.length); expect(Math.max(...f1.trace.rms_mm)).toBeCloseTo(f1.rigid_aligned_rms_mm, 3);
    expect(f1.camera.projection).toBe('orthographic'); expect(f1.diff_map.range_mm).toEqual([0, 50]);
    expect(f1.section.note).toMatch(/not the static 25 deg/);
  });
  it('static caption and labels equal the runtime templates filled from figure1.json', () => {
    const cap = html.match(/<span id="f1-cap-body">([^<]*)<\/span>/)![1];
    expect(cap).toBe(fill(en['f1.cap']));
    for (const m of html.matchAll(/data-k="([\w.]+)">(.*?)<\/(span|p)>/g)) expect(m[2], m[1]).toBe(fill(en[m[1]]));
  });
  it('initial HTML holds the figure (no JS needed) with reserved dimensions and high fetch priority', () => {
    for (const k of ['active', 'passive', 'diff', 'locator']) expect(html).toMatch(new RegExp(`src="./demo-data/figure1/${k}.webp" width="\\d+" height="\\d+"`));
    expect(html).toMatch(/active\.webp" width="560" height="1160" fetchpriority="high"/);
    expect(html).not.toMatch(/\.glb|_vl\.bin/);
  });
  it('gate and evidence numbers come from the same anchor', () => {
    expect(ev.peak.rms_mm).toBe(f1.rigid_aligned_rms_mm); expect(ev.gate.active.worst_element_J_at_peak).toBeGreaterThan(0);
    expect(ev.fullJ.sampling).toMatch(/every 2-th recorded output frame/);
  });
});

describe('Figure 2 (method)', () => {
  const data = { time: [0, 1], knee: [10, 20], act: [0, 1], diceVL: 0.9, nTets: 10855 };
  for (const narrow of [false, true]) it(`implemented flow only, unless proposed (narrow=${narrow})`, () => {
    const a = methodFigure('en', data, { narrow }); const b = methodFigure('en', data, { narrow, proposed: true });
    expect(a).not.toMatch(/m-prop/); expect((b.match(/class="m-n m-prop"/g) ?? []).length).toBe(4);
    expect(a).toMatch(/run B: a ≡ 0/); expect(a).toMatch(/evaluation only/); expect(a).not.toMatch(/validated lookup/);
    expect(methodFigure('zh', data, { narrow })).toMatch(/计算 B：a ≡ 0/);
    expect(a).toMatch(/<text/); expect(a).toMatch(/aria-label="Method:/);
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
