// Claude token usage header of the Exp Logs page (header metadata, not an experiment). The numbers come verbatim from
// docs/token_usage.json (scripts/30_token_usage.py), embedded by scripts/17 as exp_logs.json → token_usage; the same file
// generates the block under the title of docs/research_log.md. Pure string renderer (no DOM, no i18n import) so that
// the unit test can check the rendered header against the JSON in a Node environment.
export type UsageScope = {
  total: number; input: number; cache_creation: number; cache_read: number; output: number;
  n_calls: number; n_sessions: number; n_subagent_calls: number; n_subagents?: number;
};
export type TokenUsage = {
  schema_version: number; kind: string; cutoff: string | null;
  release: { id: string; window_start: string | null; window_end: string | null };
  scopes: { project: UsageScope | null; release: UsageScope | null };
  coverage: { earliest_record: string | null; complete: boolean; reason: string | null; note: { en: string; zh: string } };
  dedup: { distinct_calls: number; duplicate_records_removed: number };
};
type Tr = (key: string, vars?: Record<string, string | number>) => string;

export const COMPONENTS = ['input', 'cache_creation', 'cache_read', 'output'] as const;

/** Integer with thousands separators (locale-independent, identical in EN and ZH). */
export const groupInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Compact human form, e.g. 391.2 M. */
export function compact(n: number): string {
  for (const [d, s] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']] as [number, string][]) if (n >= d) return `${(n / d).toFixed(1)} ${s}`;
  return String(n);
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Fill a dictionary template: the template text is escaped, the substituted values are trusted markup built here. */
const fill = (tpl: string, vars: Record<string, string>) => tpl.split(/(\{\w+\})/).map((p) => {
  const m = /^\{(\w+)\}$/.exec(p); return m && m[1] in vars ? vars[m[1]] : esc(p);
}).join('');
const num = (n: number) => `<b class="u-n">${groupInt(n)}</b>`;
const hum = (n: number) => `<span class="u-c">≈ ${compact(n)}</span>`;
const short = (iso: string | null) => (iso ? iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC') : '—');

/** Inner HTML of the header block; `lang` selects the generated coverage note. */
export function usageHtml(u: TokenUsage | null | undefined, t: Tr, lang: 'en' | 'zh'): string {
  const head = `<h2 id="usage-h">${esc(t('lg.u.title'))} <span class="u-meta">${esc(t('lg.u.meta'))}</span></h2>`;
  const p = u?.scopes?.project;
  if (!u || !p) return `${head}<p class="u-line u-proj" data-total="">${esc(t('lg.u.none'))}</p>`;
  const r = u.scopes.release; const rid = (u.release?.id ?? '').toUpperCase();
  const proj = `<p class="u-line u-proj" data-total="${p.total}">${fill(t(u.coverage.complete ? 'lg.u.proj' : u.coverage.reason === 'unlogged_compactions' ? 'lg.u.projMinC' : 'lg.u.projMin'), { n: num(p.total) })} ${hum(p.total)}</p>`;
  const rel = r
    ? `<p class="u-line u-rel" data-total="${r.total}">${fill(t('lg.u.rel'), { r: esc(rid), n: num(r.total) })} ${hum(r.total)}</p>`
    : `<p class="u-line u-rel" data-total="">${fill(t('lg.u.relNone'), { r: esc(rid) })}</p>`;
  const meta = `<p class="u-note">${fill(t('lg.u.cutoff'), { c: esc(short(u.cutoff)), s: esc(short(u.release?.window_start ?? null)) })} · ${esc((lang === 'zh' && u.coverage.note.zh) || u.coverage.note.en)}</p>`;
  const row = (label: string, s: UsageScope) => `<tr><th scope="row">${esc(label)}</th>${COMPONENTS.map((k) => `<td>${groupInt(s[k])}</td>`).join('')}<td><b>${groupInt(s.total)}</b></td><td>${groupInt(s.n_calls)}</td></tr>`;
  const table = `<div class="u-wrap"><table class="u-t"><thead><tr><th>${esc(t('lg.u.scope'))}</th>${COMPONENTS.map((k) => `<th>${esc(t(`lg.u.c.${k}`))}</th>`).join('')}`
    + `<th>${esc(t('lg.u.c.total'))}</th><th>${esc(t('lg.u.c.calls'))}</th></tr></thead><tbody>${row(t('lg.u.scope.project'), p)}${r ? row(t('lg.u.scope.release', { r: rid }), r) : ''}</tbody></table></div>`;
  const calls = `<p class="u-note">${esc(t('lg.u.unit'))} ${esc(t('lg.u.calls', { n: groupInt(p.n_calls), s: groupInt(p.n_subagent_calls), d: groupInt(u.dedup?.duplicate_records_removed ?? 0) }))}</p>`;
  return `${head}${proj}${rel}${meta}<details class="u-bd"><summary>${esc(t('lg.u.breakdown'))}</summary>${table}${calls}</details>`;
}
