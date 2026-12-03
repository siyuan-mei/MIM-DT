import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { en, zh } from '../../src/locales/logs';
import { en as en1 } from '../../src/locales/en';
import { en2 } from '../../src/locales/en2';
const D = new URL('../../public/demo-data/', import.meta.url).pathname;

describe('exp logs', () => {
  it('dictionary keys: EN/ZH parity, lg. prefix, no collision with the shared dictionaries', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    for (const k of Object.keys(en)) { expect(k.startsWith('lg.')).toBe(true); expect(en[k].length).toBeGreaterThan(0); expect(zh[k].length).toBeGreaterThan(0); }
    const shared = new Set([...Object.keys(en1), ...Object.keys(en2)]);
    expect(Object.keys(en).filter((k) => shared.has(k))).toEqual([]);
  });
  it('exported archive: unique ids, valid status/evidence, every experiment has en+zh title', () => {
    const d = JSON.parse(readFileSync(D + 'exp_logs.json', 'utf8'));
    const ids = d.experiments.map((e: any) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of d.experiments) {
      expect(['completed', 'partial', 'failed', 'blocked', 'in_progress']).toContain(e.status);
      for (const v of e.evidence) expect(['measured', 'numerical', 'published', 'in_vivo', 'target']).toContain(v);
      expect(e.title.en && e.title.zh).toBeTruthy();
      expect(en[`lg.st.${e.status}`]).toBeTruthy();
    }
  });
});
