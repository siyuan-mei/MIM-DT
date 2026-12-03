import './site.css';
import './proposal.css';
import { initI18n, mountSwitch, onLang, t, getLang, setLang, registerDict } from './i18n';
import { el, fmt, getJSON } from './data';
import { PROPOSAL, Block, L2, Sec, LEGACY_ANCHORS } from './proposal_content';
import { REPORT_HEAD } from './proposal_report';
import { en as ppEn, zh as ppZh } from './locales/proposal';
import { gantt, planTable, budget } from './planning_view';
import { mountMethodFigure } from './method_fig';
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
/** V4 report: new head sections first, then the original decision cards and deliverables as Appendix A (anchors unchanged). */
const APPX: Sec[] = [{ id: 'appendix', num: 'A', title: { en: 'Appendix A — decision cards for the original questions and deliverables', zh: '附录 A——原始问题与交付内容的决策卡片' }, blocks: [] }];
const SECTIONS: Sec[] = [...REPORT_HEAD, ...APPX, ...PROPOSAL.filter((s) => s.id !== 'summary' && s.id !== 'arch')];

/** Text with inline [label](href) links → DOM nodes (content is our own; built with DOM APIs, no innerHTML). */
function rich(s: string): (Node | string)[] {
  const out: (Node | string)[] = []; const re = /\[([^\]]+)\]\(([^)\s]+)\)/g; let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const a = el('a', { href: m[2] }, m[1]) as HTMLAnchorElement;
    if (/^https?:/.test(m[2])) { a.target = '_blank'; a.rel = 'noopener'; }
    out.push(a); last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
const tx = (l: L2) => rich(fill(zh() ? l.zh : l.en));

// ---------------------------------------------------------------- architecture = Figure 2 (one shared definition, method_fig.ts)
// V4: the old drawing grouped a "validated lookup / reduced model" with the existing clip playback. The shared figure shows only
// what runs, and draws the proposed extensions (same-subject acquisition, ultrasound validation, surrogate) in their own lane.
let F1T: any = null;
function arch(): HTMLElement {
  const d = el('div', { class: 'arch-svg pp-arch f2-root' });
  mountMethodFigure(d, getLang(), { time: F1T?.time_s, knee: F1T?.knee_deg, act: F1T?.activation, mri: { img: 'mri/axial_08_img.png', ref: 'mri/axial_08_ref.png' },
    diceVL: F.dice_vl, nTets: 10855 }, { proposed: true, root: '../' });
  return d;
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
  const els = Array.from(document.querySelectorAll<HTMLElement>('#prop-root section[id], #prop-root .pp-anchor[id]'));
  // last anchor whose top is at/above the reading line (header + scroll-margin slack); else the first one below it
  let best: HTMLElement | null = null;
  for (const e of els) { if (e.getBoundingClientRect().top <= hdr + 100) best = e; else { if (!best && window.scrollY > 0) best = e; break; } }
  return best ? { id: best.id, off: best.getBoundingClientRect().top } : null;
}

function render() {
  const keep = document.readyState === 'complete' || (window as any).__mimdt?.ready ? topAnchor() : null;
  const root = $('prop-root');
  root.querySelectorAll('section').forEach((s) => s.remove());
  for (const s of SECTIONS) root.append(el('section', { id: s.id, class: 'prop-sec' }, el('h2', {}, el('span', { class: 'sn' }, s.num), ' ', ...tx(s.title)), ...s.blocks.map(block)));
  $('toc').replaceChildren(el('div', { class: 'toc-t' }, t('pp.toc')), ...SECTIONS.map((s) => el('a', { href: `#${s.id}`, class: /^(q\d|d\d|refs|crosswalk)/.test(s.id) ? 'toc-a' : '' }, `${s.num} · ${zh() ? s.title.zh : s.title.en}`)));
  $('foot-root').replaceChildren(el('p', {}, t('pp.foot.licence')), el('p', { class: 'small muted' }, t('pp.foot.note')));
  if (keep) { const e = document.getElementById(keep.id); if (e) window.scrollBy(0, e.getBoundingClientRect().top - keep.off); }
}

/** Redirect legacy V2 anchors (#r0…#r8) to their new homes. Returns the resolved id. */
function resolveAnchor(hash: string): string { const id = hash.replace(/^#/, ''); return LEGACY_ANCHORS[id] ?? id; }
function goHash() {
  if (!location.hash) return;
  const id = resolveAnchor(location.hash);
  if (id !== location.hash.slice(1)) history.replaceState(null, '', `#${id}`);
  document.getElementById(id)?.scrollIntoView();
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  try { F = await getJSON('facts.json'); } catch { F = {}; }
  try { P = await getJSON('planning.json'); } catch { P = null; }
  try { const f1 = await getJSON<any>('figure1/figure1.json'); F1T = f1.trace; E.f1 = f1; } catch { F1T = null; }
  try { const ev = await getJSON<any>('evidence.json'); E.ev = { ...ev.numbers, gate: ev.gate, pg: ev.promotion }; } catch { /* numbers show as — */ }
  render(); onLang(render);
  window.addEventListener('hashchange', goHash);
  (window as any).__mimdt = { setLang, getLang, ready: true };
  goHash();
}
main();
