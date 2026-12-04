import './site.css';
import './proposal.css';
import { initI18n, mountSwitch, onLang, onBeforeLang, t, getLang, setLang, registerDict } from './i18n';
import { el, fmt, getJSON } from './data';
import { PROPOSAL, Block, L2, Sec, LEGACY_ANCHORS } from './proposal_content';
import { REPORT_HEAD, ANSWERS, ABSTRACT, SCOPE, Ans } from './proposal_report';
import { en as ppEn, zh as ppZh } from './locales/proposal';
import { gantt, planTable, budget } from './planning_view';
import { mountMethodFigure, methodData } from './method_fig';
import './method_fig.css';

registerDict(ppEn, ppZh);

let F: any = {}; let P: any = null;
const $ = (id: string) => document.getElementById(id)!;
const zh = () => getLang() === 'zh';
let E: any = {};
const dig = (o: any, path: string) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function fill(s: string) {
  return s.replace(/\{f:(\w+):(\d)\}/g, (_, k, d) => (typeof F[k] === 'number' ? fmt(F[k], +d) : '—'))
    .replace(/\{e:([\w.]+):(\d)\}/g, (_, k, d) => { const v = dig(E, k); return typeof v === 'number' ? fmt(v, +d) : '—'; });
}
/** V5 report: a short default (abstract, method figure, four technical answers, scope). The full V4 report sections, the algorithm
 *  table and the original decision cards (Appendix A) follow as native disclosures with their original anchors (direct links open
 *  them). */
const HEAD = (id: string) => REPORT_HEAD.find((s) => s.id === id)!;
const FULL: Sec[] = [
  { ...HEAD('summary'), id: 'summary-full' },
  { id: 'methods', num: '2', title: { en: 'Algorithm table', zh: '算法表' }, blocks: HEAD('arch').blocks.filter((b) => !('svg' in b)) },
  ...REPORT_HEAD.filter((s) => s.id !== 'summary' && s.id !== 'arch'),
  { id: 'appendix', num: 'A', title: { en: 'Appendix A — decision cards for the original questions and deliverables', zh: '附录 A——原始问题与交付内容的决策卡片' }, blocks: [] },
  ...PROPOSAL.filter((s) => s.id !== 'summary' && s.id !== 'arch'),
];

/** Text with inline [label](href) links and **strong** phrases → DOM nodes (content is our own; DOM APIs, no innerHTML). */
function rich(s: string): (Node | string)[] {
  const out: (Node | string)[] = []; const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g; let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    if (m[3] !== undefined) out.push(el('strong', {}, m[3]));
    else { const a = el('a', { href: m[2] }, m[1]) as HTMLAnchorElement; if (/^https?:/.test(m[2])) { a.target = '_blank'; a.rel = 'noopener'; } out.push(a); }
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
const link = ([label, href]: [string, string]) => { const a = el('a', { href }, label) as HTMLAnchorElement; if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; } return a; };
const links = (xs: [string, string][]) => xs.flatMap((x, i) => [i ? ' · ' : '', link(x)]);
const tx = (l: L2) => rich(fill(zh() ? l.zh : l.en));

// ---------------------------------------------------------------- architecture = Figure 2 (one shared definition, method_fig.ts)
// V4: the old drawing grouped a "validated lookup / reduced model" with the existing clip playback. The shared figure shows only
// what runs, and draws the proposed extensions (same-subject acquisition, ultrasound validation, surrogate) in their own lane.
function arch(): HTMLElement {
  const d = el('figure', { class: 'mfig-host pp-arch', id: 'method' });
  mountMethodFigure(d, getLang(), methodData(E.f1, F, E.evRaw), { variant: 'report', root: '../' });
  return d;
}
/** one technical answer: input → mechanism → output, one finding, one current limit, implementation and evidence links */
function answer(a: Ans): HTMLElement {
  return el('div', { class: `pp-ans pp-ans-${a.q.toLowerCase()}`, id: a.id },
    el('h3', {}, el('span', { class: 'qn' }, a.q), ' ', ...tx(a.title)),
    el('p', {}, el('strong', {}, t('pp.a.io') + ' '), ...tx(a.io)),
    el('p', {}, el('strong', {}, t('pp.a.find') + ' '), ...tx(a.find)),
    el('p', {}, el('strong', {}, t('pp.a.lim') + ' '), ...tx(a.lim)),
    el('p', { class: 'pp-links small' }, el('b', {}, t('pp.impl') + ': '), ...links(a.impl), el('br'), el('b', {}, t('pp.evid') + ': '), ...links(a.evid)));
}
function linkMatrix(): HTMLElement {
  return el('details', { class: 'pp-more', id: 'links' }, el('summary', {}, el('h3', {}, t('pp.links'))),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, t('pp.l.q')), el('th', {}, t('pp.l.code')), el('th', {}, t('pp.l.res')))),
      el('tbody', {}, ...ANSWERS.map((a) => el('tr', {}, el('th', { scope: 'row' }, `${a.q} `, ...tx(a.title)), el('td', {}, ...links(a.impl)), el('td', {}, ...links(a.evid))))))));
}

// ---------------------------------------------------------------- blocks and page
function block(b: Block): HTMLElement | string {
  if ('p' in b) return el('p', {}, ...tx(b.p));
  if ('h' in b) return b.id ? el('h3', { id: b.id, class: 'pp-anchor' }, ...tx(b.h)) : el('h3', {}, ...tx(b.h));
  if ('list' in b) return el('ul', {}, ...b.list.map((x) => el('li', {}, ...tx(x))));
  if ('eq' in b) return el('div', { class: 'eq' }, el('code', {}, b.eq), b.note ? el('div', { class: 'small muted' }, ...tx(b.note)) : '');
  if ('table' in b) return el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ...b.table.head.map((h) => el('th', {}, ...tx(h))))),
    el('tbody', {}, ...b.table.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, ...tx(c))))))));
  if ('svg' in b) return b.svg === 'arch' ? arch() : gantt(P);
  if ('dyn' in b) return b.dyn === 'plan' ? planTable(P) : budget(P);
  if ('card' in b) return el('div', { class: 'table-wrap' }, el('table', { class: 'data pp-card' }, el('tbody', {}, ...b.card.map(([k, v]) => el('tr', {}, el('th', { scope: 'row' }, ...tx(k)), el('td', {}, ...tx(v)))))));
  if ('ev' in b) return el('p', { class: 'pp-ev small' }, t('pp.ev') + ' ', ...b.ev.flatMap((id, i) => [i ? ' · ' : '', el('a', { href: `../logs/#${id}` }, id)]));
  if ('compare' in b) { const c = b.compare;
    return el('div', { class: 'cmp' }, el('h3', {}, ...tx(c.title)), el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, ...tx(c.a)), el('th', {}, ...tx(c.b)))),
      el('tbody', {}, ...c.rows.map(([k, a, bb]) => el('tr', {}, el('th', {}, ...tx(k)), el('td', {}, ...tx(a)), el('td', {}, ...tx(bb))))))),
      el('p', {}, el('b', {}, t('pp.choice') + ' '), ...tx(c.choice)), el('p', {}, el('b', {}, t('pp.experiment') + ' '), ...tx(c.experiment))); }
  return '';
}

/** The anchor element nearest the top of the viewport (to keep the reading position across a language switch). */
function topAnchor(): { id: string; off: number } | null {
  const hdr = (document.querySelector('.topbar') as HTMLElement | null)?.offsetHeight ?? 0;
  const els = Array.from(document.querySelectorAll<HTMLElement>('#prop-root section[id], #prop-root details[open][id], #prop-root .pp-ans[id], #prop-root .pp-anchor[id]'));
  // last anchor whose top is at/above the reading line (just below the header, so the block actually at the top wins); else the first one below
  let best: HTMLElement | null = null;
  for (const e of els) { if (e.getBoundingClientRect().top <= hdr + 30) best = e; else { if (!best && window.scrollY > 0) best = e; break; } }
  return best ? { id: best.id, off: best.getBoundingClientRect().top } : null;
}

/** reading anchor captured BEFORE the language switch rewrites any text (static header strings change length too) */
let keepPending: { id: string; off: number } | null = null;
function render() {
  const keep = keepPending ?? (document.readyState === 'complete' || (window as any).__mimdt?.ready ? topAnchor() : null); keepPending = null;
  const root = $('prop-root');
  const open = new Set([...root.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.id));   // language switch keeps open parts
  root.querySelectorAll('section, details.pp-more').forEach((s) => s.remove());
  const sec = (id: string, title: string, ...kids: (Node | string)[]) => el('section', { id, class: 'prop-sec' }, el('h2', {}, title), ...kids);
  root.append(
    sec('summary', t('pp.h.abs'), el('p', { class: 'pp-abs' }, ...tx(ABSTRACT))),
    sec('arch', t('pp.h.arch'), arch(), el('p', { class: 'small muted' }, t('pp.arch.note'))),
    sec('answers', t('pp.h.ans'), ...ANSWERS.map(answer)),
    sec('scope', t('pp.h.scope'), el('p', {}, ...tx(SCOPE))),
    sec('more', t('pp.h.more'), el('p', { class: 'small muted' }, t('pp.more.note')), linkMatrix(),
      ...FULL.map((s) => { const d = el('details', { class: 'pp-more', id: s.id }, el('summary', {}, el('h3', {}, el('span', { class: 'sn' }, s.num), ' ', ...tx(s.title))), ...s.blocks.map(block)) as HTMLDetailsElement;
        if (open.has(s.id)) d.open = true; return d; })));
  $('toc').replaceChildren(el('div', { class: 'toc-t' }, t('pp.toc')),
    ...[['summary', t('pp.h.abs')], ['arch', t('pp.h.arch')], ['answers', t('pp.h.ans')], ...ANSWERS.map((a) => [a.id, `${a.q} · ${zh() ? a.title.zh : a.title.en}`]), ['scope', t('pp.h.scope')], ['more', t('pp.h.more')]]
      .map(([id, label]) => el('a', { href: `#${id}`, class: /^ans-/.test(id) ? 'toc-a toc-sub' : '' }, label)),
    ...FULL.map((s) => el('a', { href: `#${s.id}`, class: 'toc-sub toc-more' }, `${s.num} · ${zh() ? s.title.zh : s.title.en}`)));
  $('foot-root').replaceChildren(el('p', {}, t('pp.foot.licence')), el('p', { class: 'small muted' }, t('pp.foot.note')));
  if (keep) { const e = document.getElementById(keep.id); if (e) window.scrollBy(0, e.getBoundingClientRect().top - keep.off); }
}

/** Redirect legacy V2 anchors (#r0…#r8) to their new homes. Returns the resolved id. */
function resolveAnchor(hash: string): string { const id = hash.replace(/^#/, ''); return LEGACY_ANCHORS[id] ?? id; }
function goHash() {
  if (!location.hash) return;
  const id = resolveAnchor(location.hash);
  if (id !== location.hash.slice(1)) history.replaceState(null, '', `#${id}`);
  const e = document.getElementById(id); if (!e) return;
  for (let p: HTMLElement | null = e; p; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true;   // a direct link opens its disclosure
  e.scrollIntoView();
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  try { F = await getJSON('facts.json'); } catch { F = {}; }
  try { P = await getJSON('planning.json'); } catch { P = null; }
  try { const f1 = await getJSON<any>('figure1/figure1.json'); E.f1 = f1; } catch { /* figure numbers show as — */ }
  try { const ev = await getJSON<any>('evidence.json'); E.evRaw = ev; E.ev = { ...ev.numbers, gate: ev.gate, pg: ev.promotion, bnd: ev.boundary }; } catch { /* numbers show as — */ }
  render(); onBeforeLang(() => { keepPending = topAnchor(); }); onLang(render);
  window.addEventListener('hashchange', goHash);
  (window as any).__mimdt = { setLang, getLang, ready: true };
  goHash();
}
main();
