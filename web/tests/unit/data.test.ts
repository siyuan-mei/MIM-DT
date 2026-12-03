import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { en } from '../../src/locales/en';
import { zh } from '../../src/locales/zh';
import { en2 } from '../../src/locales/en2';
import { zh2 } from '../../src/locales/zh2';
import { PROPOSAL } from '../../src/proposal_content';
const D = new URL('../../public/demo-data/', import.meta.url).pathname;
const J = (p: string) => JSON.parse(readFileSync(D + p, 'utf8'));

describe('i18n dictionaries', () => {
  const E = { ...en, ...en2 }; const Z = { ...zh, ...zh2 };
  it('every English key has a Chinese translation and vice versa (anatomy names excepted)', () => {
    const missingZh = Object.keys(E).filter((k) => !(k in Z) && E[k] !== '');
    const extraZh = Object.keys(Z).filter((k) => !(k in E) && !k.startsWith('anat.'));
    expect(missingZh).toEqual([]); expect(extraZh).toEqual([]);
  });
  it('placeholders match between languages', () => {
    for (const k of Object.keys(E)) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
      if (Z[k] !== undefined) expect(ph(Z[k]), k).toBe(ph(E[k]));
    }
  });
  it('proposal: four questions, seven deliverables, bilingual titles (details in proposal.test.ts)', () => {
    const ids = PROPOSAL.map((s) => s.id);
    for (const id of ['summary', 'crosswalk', 'arch', 'q1', 'q2', 'q3', 'q4', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']) expect(ids, id).toContain(id);
    for (const s of PROPOSAL) { expect(s.title.en).toBeTruthy(); expect(s.title.zh).toBeTruthy(); }
  });
});

describe('demo-data contracts', () => {
  it('facts used by the landing page exist and are finite', () => {
    const f = J('facts.json');
    for (const k of ['dice_mean', 'dice_vl', 'hjc', 'ik_max', 'beam_err_pct', 'f0', 'f1', 'dv_max_pct', 'l0', 'l90', 'mb_initial', 'emg_r'])
      expect(Number.isFinite(f[k]), k).toBe(true);
    expect(f.dice_mean).toBeGreaterThan(0.5); expect(f.dice_mean).toBeLessThan(1);
  });
  it('planning: PoC within 8–12 weeks, dependencies respected', () => {
    const p = J('planning.json'); expect(p.poc.weeks).toBeGreaterThanOrEqual(8); expect(p.poc.weeks).toBeLessThanOrEqual(12);
    const end = Object.fromEntries(p.poc.wps.map((w: any) => [w[0], w[4]]));
    for (const w of p.poc.wps) for (const d of w[2]) expect(w[3], `${w[0]} after ${d}`).toBeGreaterThanOrEqual(end[d]);
  });
  it('motion sequences are cross-subject, monotonic, with per-muscle signals', () => {
    for (const f of ['motion/opencap_squats.json', 'motion/uci_seated_extension.json']) {
      const m = J(f); expect(m.provenance).toContain('cross_subject_transfer');
      for (let i = 1; i < m.time.length; i++) expect(m.time[i]).toBeGreaterThan(m.time[i - 1]);
      expect(Object.keys(m.muscles).length).toBeGreaterThan(20);
      expect(m.muscles.vaslat_r.mtu_length_mm.length).toBe(m.time.length);
    }
  });
  it('EMG: activation bounded, channels complete', () => {
    const e = J('signals/emg_uci_n1_seated.json');
    for (const c of ['RF', 'BF', 'VM', 'ST']) { const a = e.channels[c].activation_50hz; expect(a.length).toBe(e.time.length); expect(Math.min(...a)).toBeGreaterThanOrEqual(0); expect(Math.max(...a)).toBeLessThanOrEqual(1); }
  });
  it('deformation binaries match the surface topology; teaser panels exist', () => {
    const lab = J('deformation/deform_lab.json'); const surf = J('deformation/vl_surface.json'); const n = surf.V0_femur_frame.length * 3;
    expect(readFileSync(D + lab.geometric.bin).byteLength / 2).toBe(n * lab.geometric.knee_deg.length);
    expect(readFileSync(D + lab.fem.bin).byteLength / 4).toBe(n * lab.fem.states.length);
    for (const p of ['a_mri', 'b_anatomy', 'c_functional', 'd_motion', 'e_emg', 'f_fem']) expect(existsSync(D + `teaser/panel_${p}.png`)).toBe(true);
  });
});
