import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROPOSAL, LEGACY_ANCHORS } from '../../src/proposal_content';
import { en, zh, ROLE_KEYS } from '../../src/locales/proposal';
import { en as en1 } from '../../src/locales/en';
import { en2 } from '../../src/locales/en2';
const D = new URL('../../public/demo-data/', import.meta.url).pathname;
const J = (p: string) => JSON.parse(readFileSync(D + p, 'utf8'));

type L2 = { en: string; zh: string };
function pairs(o: any, out: L2[] = []): L2[] {
  if (o && typeof o === 'object') {
    if (typeof o.en === 'string' && typeof o.zh === 'string' && Object.keys(o).length === 2) out.push(o);
    else for (const v of Object.values(o)) pairs(v, out);
  }
  return out;
}
const ALL = pairs(PROPOSAL);
const IDS = new Set<string>([...PROPOSAL.map((s) => s.id), ...PROPOSAL.flatMap((s) => s.blocks.flatMap((b: any) => ('h' in b && b.id ? [b.id] : [])))]);
const MAX_E = 22;

describe('proposal structure', () => {
  it('has the required anchors: summary, crosswalk, arch, q1–q4, d1–d7, plan, budget', () => {
    for (const id of ['summary', 'crosswalk', 'arch', 'q1', 'q2', 'q3', 'q4', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'plan', 'budget']) expect(IDS.has(id), id).toBe(true);
  });
  it('legacy anchors r0–r8 map to existing anchors', () => {
    for (let i = 0; i <= 8; i++) { const to = LEGACY_ANCHORS[`r${i}`]; expect(to, `r${i}`).toBeTruthy(); expect(IDS.has(to), `r${i} → ${to}`).toBe(true); }
  });
  it('each question has a decision card with algorithm, inputs/outputs or implementation, and a rejection experiment', () => {
    for (const q of ['q1', 'q2', 'q3', 'q4']) {
      const s = PROPOSAL.find((x) => x.id === q)!; const card = s.blocks.find((b: any) => 'card' in b) as any;
      expect(card, q).toBeTruthy();
      const labels = card.card.map((r: L2[]) => r[0].en);
      expect(labels, q).toContain('Algorithm'); expect(labels, q).toContain('Experiment that could reject it');
    }
  });
  it('every bilingual cell is non-empty in both languages', () => {
    for (const p of ALL) { expect(p.en.trim().length, JSON.stringify(p)).toBeGreaterThan(0); expect(p.zh.trim().length, JSON.stringify(p)).toBeGreaterThan(0); }
  });
  it('placeholders refer to numeric facts and match between languages', () => {
    const f = J('facts.json'); const ph = (s: string) => (s.match(/\{f:\w+:\d\}/g) ?? []).sort().join(',');
    for (const p of ALL) {
      expect(ph(p.zh), p.en).toBe(ph(p.en));
      for (const m of p.en.matchAll(/\{f:(\w+):\d\}/g)) expect(Number.isFinite(f[m[1]]), m[1]).toBe(true);
    }
  });
  it('internal links resolve; evidence links point to existing Exp Logs ids', () => {
    const links = ALL.flatMap((p) => [...p.en.matchAll(/\]\(([^)]+)\)/g), ...p.zh.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]));
    expect(links.length).toBeGreaterThan(20);
    for (const h of links) {
      if (h.startsWith('#')) expect(IDS.has(h.slice(1)), h).toBe(true);
      else if (h.startsWith('../logs/')) { const m = h.match(/^\.\.\/logs\/(?:#E(\d{2}))?$/); expect(m, h).toBeTruthy(); if (m?.[1]) expect(+m[1]).toBeLessThanOrEqual(MAX_E); }
      else expect(h, h).toMatch(/^(\.\.\/|https:\/\/)/);
    }
    for (const s of PROPOSAL) for (const b of s.blocks as any[]) if ('ev' in b) for (const e of b.ev) { expect(e).toMatch(/^E\d{2}$/); expect(+e.slice(1)).toBeLessThanOrEqual(MAX_E); }
  });
});

describe('proposal dictionary', () => {
  it('EN/ZH key parity and matching {var} placeholders', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(en)) expect(ph(zh[k]), k).toBe(ph(en[k]));
  });
  it('keys are namespaced and do not collide with the shared dictionaries', () => {
    for (const k of Object.keys(en)) { expect(k.startsWith('pp.'), k).toBe(true); expect(k in en1 || k in en2, k).toBe(false); }
  });
  it('plan strings match planning.json (no drift between the plan and its translation)', () => {
    const p = J('planning.json');
    expect(p.poc.weeks).toBeGreaterThanOrEqual(8); expect(p.poc.weeks).toBeLessThanOrEqual(12);
    for (const w of p.poc.wps) {
      expect(en[`pp.poc.${w[0]}.t`], w[0]).toBe(w[1]);
      expect(en[`pp.poc.${w[0]}.out`], w[0]).toBe(w[5]); expect(en[`pp.poc.${w[0]}.acc`], w[0]).toBe(w[6]); expect(en[`pp.poc.${w[0]}.dep`], w[0]).toBe(w[7]);
      expect(en[`pp.poc.${w[0]}.rec`], w[0]).toBeTruthy();
    }
    expect(Object.keys(p.poc.person_weeks)).toEqual(ROLE_KEYS);
    for (const l of ['low', 'expected', 'high']) expect(Number.isFinite(p.poc.budget_EUR[l].total), l).toBe(true);
  });
});
