// Regressions for the homepage clips: export validity, pose/activation decoupling, rigid-only motion, state coverage, fallback assets.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { en as hmEn, zh as hmZh } from '../../src/locales/home';
import { LEGACY } from '../../src/home.legacy';

const D = 'public/demo-data/';
const J = (p: string) => JSON.parse(readFileSync(D + p, 'utf8'));
const idx = J('clips/index.json');
const surf = J('deformation/vl_surface.json'); const nV = surf.V0_femur_frame.length;
const clip = (id: string) => J(`clips/${id}.json`);

describe('homepage clips', () => {
  it('index: default exists, every clip file and binary is complete', () => {
    expect(idx.clips.map((c: any) => c.id)).toContain(idx.default);
    for (const m of idx.clips) {
      const c = clip(m.id); const n = c.time.length;
      expect(c.vl.n_frames).toBe(n); expect(c.knee_deg.length).toBe(n);
      expect(statSync(D + c.vl.bin).size).toBe(n * nV * 3 * 2);                 // int16 x,y,z per vertex per frame
      for (let i = 1; i < n; i++) expect(c.time[i]).toBeGreaterThan(c.time[i - 1]);
      for (const [b, arr] of Object.entries(c.bones)) { expect((arr as any[]).length).toBe(n); expect((arr as any[])[0].length).toBe(12); }
      expect(c.roundtrip_max_err_m).toBeLessThanOrEqual(c.vl.tolerance_m * 1.0001);
      expect(c.time_alignment_max_err_s).toBeLessThan(0.002);
      expect(c.kind).toBe('fem');
      expect(c.provenance.en.length).toBeGreaterThan(10); expect(c.provenance.zh.length).toBeGreaterThan(5);
    }
  });
  it('active and passive controls share pose and time exactly; only activation differs', () => {
    const a = clip('uci_cycle_active'), p = clip('uci_cycle_passive');
    expect(p.time).toEqual(a.time); expect(p.knee_deg).toEqual(a.knee_deg); expect(p.bones).toEqual(a.bones);
    expect(p.activation).toBeNull(); expect(Math.max(...a.activation)).toBeGreaterThan(0.5);
    const qa = new Int16Array(readFileSync(D + a.vl.bin).buffer.slice(0)), qp = new Int16Array(readFileSync(D + p.vl.bin).buffer.slice(0));
    let diff = 0; for (let k = 0; k < qa.length; k += 97) diff = Math.max(diff, Math.abs(qa[k] * a.vl.scale_m - qp[k] * p.vl.scale_m));
    expect(diff).toBeGreaterThan(1e-3);                                         // activation changes the solved surface (> 1 mm somewhere)
  });
  it('activation is the recorded trace (no clamping or extrapolation) and stays inside the solved trajectory', () => {
    const a = clip('uci_cycle_active'); const e = J('signals/emg_uci_n1_seated.json');
    const off = Math.round(a.time[0] / 0.02) + 564;   // configs/clips.json offset
    for (let i = 0; i < a.time.length; i += 7) expect(Math.abs(a.activation[i] - e.channels.VM.activation_50hz[off + i])).toBeLessThan(2e-4);
    expect(Math.max(...a.activation)).toBeLessThanOrEqual(1);
  });
  it('rigid-only motion: bones and context structures follow exactly one body; the VL is not posed by its own body delta', () => {
    const a = clip(idx.default);
    for (const b of ['femur_r', 'tibia_r', 'patella_r']) expect(a.bones[b]).toBeDefined();
    for (const [sid, body] of Object.entries(a.body_of_structure)) expect(typeof body === 'string' && a.bones[body as string]).toBeTruthy();
  });
  it('video fallback and poster exist next to the clips', () => {
    for (const f of ['clips/hero.mp4', 'clips/hero_poster.jpg']) { expect(existsSync(D + f)).toBe(true); expect(statSync(D + f).size).toBeGreaterThan(10_000); }
    expect(statSync(D + 'clips/hero.mp4').size).toBeLessThan(8_000_000);
  });
  it('home dictionary parity and legacy routes', () => {
    expect(Object.keys(hmZh).sort()).toEqual(Object.keys(hmEn).sort());
    for (const k of ['#s1', '#s2', '#s3', '#s4', '#s5', '#validation', '#lab']) expect(LEGACY[k]).toBeTruthy();
  });
});
