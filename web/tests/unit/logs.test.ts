import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { en, zh } from '../../src/locales/logs';
import { en as en1 } from '../../src/locales/en';
import { en2 } from '../../src/locales/en2';
import { usageHtml, groupInt, compact, COMPONENTS } from '../../src/usage';
const D = new URL('../../public/demo-data/', import.meta.url).pathname;
// docs/token_usage.json of the repository checkout (web/ inside the repo, or $MIMDT_ROOT when tests run from a build copy)
const USAGE_SRC = [new URL('../../../docs/token_usage.json', import.meta.url).pathname,
  `${(globalThis as any).process?.env?.MIMDT_ROOT ?? '/nonexistent'}/docs/token_usage.json`].find((p) => existsSync(p));
const fillT = (dict: Record<string, string>) => (k: string, v?: Record<string, string | number>) =>
  Object.entries(v ?? {}).reduce((s, [a, b]) => s.split(`{${a}}`).join(String(b)), dict[k] ?? k);
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');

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
  it('token usage header: rendered from the exported aggregate, identical to docs/token_usage.json', () => {
    const u = JSON.parse(readFileSync(D + 'exp_logs.json', 'utf8')).token_usage;
    expect(u, 'exp_logs.json must embed token_usage (run scripts/30 then scripts/17)').toBeTruthy();
    if (USAGE_SRC) expect(u).toEqual(JSON.parse(readFileSync(USAGE_SRC, 'utf8')));
    const p = u.scopes.project, r = u.scopes.release;
    expect(p.total).toBe(COMPONENTS.reduce((s, k) => s + p[k], 0));
    if (r) expect(r.total).toBeLessThanOrEqual(p.total);
    for (const [lang, dict] of [['en', en], ['zh', zh]] as const) {
      const html = usageHtml(u, fillT(dict), lang);
      const plain = text(html);
      expect(html).toContain(`data-total="${p.total}"`);
      expect(plain).toContain(groupInt(p.total)); expect(plain).toContain(compact(p.total));
      if (r) { expect(html).toContain(`data-total="${r.total}"`); expect(plain).toContain(groupInt(r.total)); }
      for (const k of COMPONENTS) expect(plain).toContain(groupInt(p[k]));
      expect(plain).toContain(u.coverage.note[lang]);
      expect(plain).toContain(dict['lg.u.title']);
      const first = fillT(dict)(u.coverage.complete ? 'lg.u.proj' : u.coverage.reason === 'unlogged_compactions' ? 'lg.u.projMinC' : 'lg.u.projMin', { n: groupInt(p.total) });
      expect(plain).toContain(first);
      expect(html.indexOf('u-proj')).toBeLessThan(html.indexOf('u-rel'));   // line 1 project, line 2 release
      expect(html).toContain('<details');
    }
    expect(groupInt(1234567)).toBe('1,234,567'); expect(compact(391179265)).toBe('391.2 M');
    expect(text(usageHtml(null, fillT(zh), 'zh'))).toContain('暂无可核实用量');
  });
});
