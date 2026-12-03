import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
const D = new URL('../../public/demo-data/', import.meta.url).pathname;
const J = (p: string) => JSON.parse(readFileSync(D + p, 'utf8'));

describe('demo-data contracts', () => {
  it('manifest references existing files and labels cross-subject data', () => {
    const m = J('manifest.json');
    for (const s of m.motion.sequences) { expect(existsSync(D + s.file)).toBe(true); expect(s.provenance).toContain('cross_subject_transfer'); }
    expect(m.overview.status.length).toBeGreaterThan(5);
  });
  it('anatomy structures carry provenance and colors', () => {
    const a = J('anatomy/anatomy.json');
    expect(a.structures.length).toBeGreaterThan(60);
    for (const s of a.structures) { expect(s.provenance_reference).toBeTruthy(); expect(s.color).toMatch(/^#/); }
  });
  it('deformation binaries match the surface topology', () => {
    const lab = J('deformation/deform_lab.json'); const surf = J('deformation/vl_surface.json');
    const n = surf.V0_femur_frame.length * 3;
    const g = readFileSync(D + lab.geometric.bin).byteLength / 2; expect(g % n).toBe(0); expect(g / n).toBe(lab.geometric.knee_deg.length);
    if (lab.fem.available) { const f = readFileSync(D + lab.fem.bin).byteLength / 4; expect(f / n).toBe(lab.fem.states.length); }
  });
  it('activation signals are bounded in [0, 1]', () => {
    const e = J('signals/emg_uci_n1_seated.json');
    for (const v of e.activation_VM) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    expect(e.time.length).toBe(e.activation_VM.length);
  });
  it('motion timelines are monotonic and per-frame transforms complete', () => {
    for (const f of ['motion/opencap_squats.json', 'motion/uci_seated_extension.json']) {
      const m = J(f); for (let i = 1; i < m.time.length; i++) expect(m.time[i]).toBeGreaterThan(m.time[i - 1]);
      for (const arr of Object.values(m.deltas) as number[][][]) { expect(arr.length).toBe(m.time.length); expect(arr[0].length).toBe(12); }
    }
  });
});
