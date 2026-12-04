// Exp Logs: browsable experiment archive (demo-data/exp_logs.json from docs/exp_logs.json via scripts/17) plus the
// handover material of the former technical-documentation page (document list, traceability, status, quantitative
// tables, findings, limitations, reproducibility from manifest.json). Language switches re-render text only; the
// filter state and the scroll position are kept.
import './site.css';
import './logs.css';
import './usage.css';
import { initI18n, mountSwitch, onLang, t, getLang, setLang, registerDict } from './i18n';
import { en as lgEn, zh as lgZh } from './locales/logs';
import { DATA, el, getJSON } from './data';
import { usageHtml, type TokenUsage } from './usage';

registerDict(lgEn, lgZh);

const $ = (id: string) => document.getElementById(id)!;
const GH = 'https://github.com/siyuan-mei/MIM-DT/blob/main/';
const STATUSES = ['completed', 'partial', 'failed', 'blocked', 'in_progress'];
const EVIDENCE = ['measured', 'numerical', 'published', 'in_vivo', 'target'];

type IO = { path: string; units: string };
type Exp = {
  id: string; date: string; stage: string; rq: string[]; title: { en: string; zh: string }; status: string; evidence: string[];
  source: string; code: string[]; inputs: IO[]; outputs: IO[]; command: string; slurm: string[]; metric: string; baseline: string;
  result: string; interpretation: { en: string; zh: string }; log_anchor?: string | null;
  failures?: { run: string; reason: string; resolution: string }[]; sensitivity?: { parameter: string; values: string; effect: string }[];
  blocker?: { attempted: string; reason: string; best_result: string; missing_input: string; acceptance_test: string };
};

let LOGS: { experiments: Exp[]; token_usage?: TokenUsage | null } | null = null; let loadErr = '';
let M: any = null; let build: any = null;
const filter = { status: '', evidence: '' };

const DOCS: [string, string][] = [['docs/00_project_overview.md', 'lg.docs.d.overview'], ['docs/01_anatomical_reconstruction.md', 'lg.docs.d.rq1'], ['docs/02_multimodal_fusion.md', 'lg.docs.d.rq2'],
  ['docs/03_muscle_deformation.md', 'lg.docs.d.rq3'], ['docs/04_validation_generalization.md', 'lg.docs.d.rq4'], ['docs/research_log.md', 'lg.docs.d.log'], ['docs/implementation_status.md', 'lg.docs.d.status'],
  ['docs/data_provenance.md', 'lg.docs.d.prov'], ['docs/data_availability.md', 'lg.docs.d.avail'], ['docs/literature_review.md', 'lg.docs.d.lit'], ['docs/limitations_and_future_work.md', 'lg.docs.d.limits'],
  ['docs/project_management.md', 'lg.docs.d.pm'], ['docs/environment_setup.md', 'lg.docs.d.env'], ['docs/web_demo.md', 'lg.docs.d.web'], ['THIRD_PARTY_NOTICES.md', 'lg.docs.d.third']];
// displayed result → code → data → output → documentation
const TRACE: [string, string, string, string, string][] = [
  ['lg.docs.t.seg', 'scripts/02_musclemap_infer.py, 03_benchmark_segmentation.py', 'UM MRI (CC0)', 'results/metrics/segmentation_benchmark.csv', 'docs/01_anatomical_reconstruction.md'],
  ['lg.docs.t.mesh', 'scripts/04_reconstruct_meshes.py, src/mimdt/meshing.py', 'UM labels + STL', 'results/metrics/mesh_qa.csv', 'docs/01_anatomical_reconstruction.md'],
  ['lg.docs.t.reg', 'scripts/05_register_bones_tps.py', 'MRI meshes + Rajagopal bones', 'results/personalization/registration.json', 'docs/02_multimodal_fusion.md'],
  ['lg.docs.t.osim', 'scripts/07_opensim_personalize_motion.py', 'OpenCap trial, UCI goniometer', 'results/motion/opensim_report.json', 'docs/02_multimodal_fusion.md'],
  ['lg.docs.t.emg', 'scripts/10_emg_activation.py', 'UCI EMG (CC BY 4.0)', 'results/motion/emg_report.json', 'docs/02_multimodal_fusion.md'],
  ['lg.docs.t.geo', 'scripts/09_geometric_deformation.py, src/mimdt/boundary.py', 'VL surface + OpenSim FK', 'results/deformation/geometric_model.json', 'docs/03_muscle_deformation.md'],
  ['lg.docs.t.fem', 'src/artisynth/mimdt/*.java, scripts/08a–08e', 'VL tets (Gmsh)', 'results/deformation/fem_summary.json', 'docs/03_muscle_deformation.md'],
  ['lg.docs.t.web', 'scripts/06, 11–14; web/', 'all of the above', 'web/public/demo-data/', 'docs/web_demo.md']];

const L = (o: { en: string; zh: string } | undefined) => (o ? (getLang() === 'zh' && o.zh ? o.zh : o.en) : '');
/** GitHub link for a repository path; off-repository ($MIMDT_WORK/…) paths and globs are shown as code. */
function pathNode(p: string) {
  if (p.startsWith('$') || /[*?]/.test(p) && !p.includes('/')) return el('code', {}, p);
  const clean = p.replace(/\/[^/]*[*?][^/]*$/, '');
  return el('a', { href: GH + clean }, el('code', {}, p));
}
const ioList = (xs: IO[]) => xs.length ? el('ul', { class: 'lg-io' }, ...xs.map((x) => el('li', {}, pathNode(x.path), x.units ? ` — ${x.units}` : ''))) : t('lg.none');
const st = (s: string) => el('span', { class: `lg-st ${s}` }, t(`lg.st.${s}`));
const evs = (e: string[]) => e.length ? el('span', {}, ...e.map((x) => el('span', { class: `lg-ev ${x}` }, t(`lg.ev.${x}`)))) : el('span', { class: 'lg-ev none' }, t('lg.ev.none'));
function tbl(head: string[], rows: (string | Node)[][], cls = 'lg-t') {
  return el('div', { class: 'lg-wrap' }, el('table', { class: cls }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))))));
}
const kv = (rows: [string, string | Node][]) => el('table', { class: 'lg-kv' }, el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row' }, t(k)), el('td', {}, v || t('lg.none'))))));
const visible = (e: Exp) => (!filter.status || e.status === filter.status) && (!filter.evidence || (filter.evidence === 'none' ? e.evidence.length === 0 : e.evidence.includes(filter.evidence)));

function renderToc(exps: Exp[]) {
  $('lg-toc').replaceChildren(el('div', { class: 't' }, t('lg.toc')), el('a', { href: '#usage' }, t('lg.u.title')), el('a', { href: '#index' }, t('lg.toc.index')),
    el('div', { class: 't' }, t('lg.toc.exps')), ...exps.map((e) => el('a', { class: 'sub', href: `#${e.id}` }, `${e.id} · ${L(e.title)}`)),
    el('div', { class: 't' }, t('lg.toc.handover')),
    ...[['documents', 'lg.docs.list'], ['trace', 'lg.docs.trace'], ['overview', 'lg.docs.status'], ['validation', 'lg.docs.validation'], ['findings', 'lg.docs.findings'],
      ['limitations', 'lg.docs.limits'], ['repro', 'lg.docs.repro']].map(([id, k]) => el('a', { class: 'sub', href: `#${id}` }, t(k))));
}

function renderFilter(n: number, m: number) {
  const sel = (id: string, key: 'status' | 'evidence', opts: string[], prefix: string) => {
    const s = el('select', { id, 'aria-label': t(`lg.f.${key}`) }, el('option', { value: '' }, t('lg.f.all')),
      ...opts.map((o) => el('option', { value: o }, t(`${prefix}${o}`)))) as HTMLSelectElement;
    s.value = filter[key];
    s.onchange = () => { filter[key] = s.value; applyFilter(); };
    return el('label', {}, t(`lg.f.${key}`), s);
  };
  const reset = el('button', { type: 'button', id: 'lg-f-reset' }, t('lg.f.reset')) as HTMLButtonElement;
  reset.onclick = () => { filter.status = ''; filter.evidence = ''; renderAll(); };
  $('lg-filter').replaceChildren(sel('lg-f-status', 'status', STATUSES, 'lg.st.'), sel('lg-f-evidence', 'evidence', [...EVIDENCE, 'none'], 'lg.ev.'), reset,
    el('span', { class: 'cnt', id: 'lg-count' }, t('lg.f.count', { n, m })));
}

function applyFilter() {
  if (!LOGS) return;
  let n = 0;
  for (const e of LOGS.experiments) {
    const v = visible(e); if (v) n++;
    document.querySelector(`#lg-index tr[data-id="${e.id}"]`)?.classList.toggle('lg-hidden', !v);
    document.getElementById(e.id)?.classList.toggle('lg-hidden', !v);
  }
  $('lg-count').textContent = t('lg.f.count', { n, m: LOGS.experiments.length });
  document.getElementById('lg-empty')?.classList.toggle('lg-hidden', n > 0);
}

function renderExp(e: Exp): HTMLElement {
  const sec = el('section', { id: e.id, class: 'lg-exp' },
    el('a', { class: 'lg-top', href: '#index' }, t('lg.top')),
    el('h3', {}, `${e.id} · ${L(e.title)}`),
    el('div', { class: 'meta' }, e.date || '', e.stage ? `· ${e.stage}` : '', e.rq.length ? `· ${e.rq.join(', ')}` : '', st(e.status), evs(e.evidence),
      e.log_anchor ? el('a', { href: `${GH}docs/research_log.md#${e.log_anchor}` }, t('lg.logref')) : ''));
  if (e.status === 'in_progress' && !e.result) sec.append(el('p', { class: 'lg-pending' }, t('lg.pending')));
  const rows: [string, string | Node][] = [
    ['lg.k.source', e.source], ['lg.k.code', e.code.length ? el('span', {}, ...e.code.flatMap((c, i) => [i ? ', ' : '', pathNode(c)])) : ''],
    ['lg.k.inputs', ioList(e.inputs)], ['lg.k.outputs', ioList(e.outputs)], ['lg.k.command', e.command ? el('pre', {}, e.command) : ''],
    ['lg.k.slurm', e.slurm.join(', ')], ['lg.k.metric', e.metric], ['lg.k.baseline', e.baseline], ['lg.k.result', e.result],
    ['lg.k.interp', L(e.interpretation)], ['lg.k.evidence', evs(e.evidence)]];
  if (e.status !== 'in_progress' || e.result || e.source) sec.append(kv(rows));
  if (e.failures?.length) sec.append(el('h4', {}, t('lg.fail.title')), tbl([t('lg.fail.run'), t('lg.fail.reason'), t('lg.fail.res')], e.failures.map((f) => [f.run, f.reason, f.resolution])));
  if (e.sensitivity?.length) sec.append(el('h4', {}, t('lg.sens.title')), tbl([t('lg.sens.p'), t('lg.sens.v'), t('lg.sens.e')], e.sensitivity.map((s) => [s.parameter, s.values, s.effect])));
  if (e.blocker) {
    const b = e.blocker;
    sec.append(el('div', { class: 'lg-blk' }, el('h4', {}, t('lg.blk.title')), kv([['lg.blk.attempted', b.attempted], ['lg.blk.reason', b.reason], ['lg.blk.best', b.best_result],
      ['lg.blk.missing', b.missing_input], ['lg.blk.accept', b.acceptance_test]])));
  }
  return sec;
}

function renderLogs() {
  if (!LOGS) {
    $('lg-index').replaceChildren(el('p', { class: 'lg-pending' }, t('lg.err', { e: loadErr }))); $('lg-exps').replaceChildren(); $('lg-filter').replaceChildren();
    renderToc([]); return;
  }
  const exps = LOGS.experiments;
  $('lg-legend').replaceChildren(el('div', { class: 'lg-legend', 'aria-label': t('lg.ev.title') }, el('b', {}, t('lg.ev.title')),
    ...EVIDENCE.map((k) => el('span', {}, el('span', { class: `lg-ev ${k}` }, t(`lg.ev.${k}`)), ' ', el('span', { class: 'd' }, t(`lg.ev.${k}.d`))))));
  renderFilter(exps.filter(visible).length, exps.length);
  $('lg-index').replaceChildren(tbl([t('lg.h.id'), t('lg.h.date'), t('lg.h.title'), t('lg.h.stage'), t('lg.h.status'), t('lg.h.evidence')], []),
    el('p', { id: 'lg-empty', class: 'lg-pending lg-hidden' }, t('lg.empty')));
  const tb = $('lg-index').querySelector('tbody')!;
  for (const e of exps) {
    tb.append(el('tr', { 'data-id': e.id }, el('td', { class: 'id' }, el('a', { href: `#${e.id}` }, e.id)), el('td', { class: 'dt' }, e.date || '—'),
      el('td', {}, el('a', { href: `#${e.id}` }, L(e.title))), el('td', {}, [e.stage, ...e.rq].filter(Boolean).join(' · ')), el('td', {}, st(e.status)), el('td', {}, evs(e.evidence))));
  }
  $('lg-exps').replaceChildren(...exps.map(renderExp));
  renderToc(exps);
  applyFilter();
}

function renderHandover() {
  $('doc-list').replaceChildren(el('ul', { class: 'doclist' }, ...DOCS.map(([p, k]) => el('li', {}, el('a', { href: GH + p }, p), ' — ', t(k)))));
  const commit = build?.commit ?? M?.repro?.commit ?? '';
  const link = (p: string) => el('a', { href: GH + p.split(',')[0].trim().replace(/\*.*$/, '').replace(/–.*$/, '') }, p);
  $('trace-root').replaceChildren(tbl([t('lg.docs.t.h1'), t('lg.docs.t.h2'), t('lg.docs.t.h3'), t('lg.docs.t.h4'), t('lg.docs.t.h5')],
    TRACE.map(([k, code, data, out, doc]) => [t(k), link(code), data, link(out), link(doc)]), 'lg-t data'),
    el('p', { class: 'small muted' }, t('lg.docs.t.commit', { c: String(commit).slice(0, 7) })));
  if (!M) return;
  $('status-root').replaceChildren(tbl(['Stage', 'Status', 'Evidence / note'], M.overview.status.map((s: any) => [s.stage, el('span', { class: `status st-${s.status.split(' ')[0]}` }, s.status), s.note]), 'lg-t data'));
  const v = $('validation-root'); v.replaceChildren();
  for (const blk of M.validation.blocks) {
    v.append(el('h4', {}, blk.title, ' ', el('span', { class: 'small muted' }, `(${blk.evidence})`)));
    if (blk.text) v.append(el('p', {}, blk.text));
    if (blk.table) v.append(tbl(blk.table.headers, blk.table.rows, 'lg-t data'));
    if (blk.figure) v.append(el('figure', { class: 'fig' }, el('img', { src: DATA + blk.figure, alt: blk.title, loading: 'lazy', style: 'max-width:100%;height:auto' }), blk.caption ? el('figcaption', {}, blk.caption) : ''));
    if (blk.download) v.append(el('p', { class: 'small' }, ...blk.download.map((d: string) => el('a', { href: DATA + d, download: '' }, d.split('/').pop() + ' '))));
  }
  $('findings-root').replaceChildren(...M.findings.map((f: any) => el('details', { class: 'rq' }, el('summary', {}, el('b', {}, `${f.rq} · ${f.title}`), ` (${f.category})`),
    el('table', { class: 'lg-kv' }, el('tbody', {}, ...[['Problem', f.problem], ['Method', f.method], ['Input → output', f.io], ['Why', f.why], ['Implemented', f.implemented], ['Observed', f.observed],
      ['Evidence', f.evidence], ['Limitation', f.limitation], ['Future', f.future]].map(([a, b]) => el('tr', {}, el('th', {}, a), el('td', { html: b }))))),
    el('p', {}, el('a', { href: GH + f.doc }, f.doc)))));
  $('limits-root').replaceChildren(el('ul', {}, ...M.limitations.items.map((x: any) => el('li', {}, el('b', {}, x.title + ': '), x.text))));
  const r = M.repro;
  $('repro-root').replaceChildren(tbl(['Item', 'Value'], [['Repository', el('a', { href: r.repository }, r.repository)], ['Commit', String(commit)], ['Containers', r.containers.join('; ')],
    ['Datasets', r.datasets.join('; ')], ['Models', r.models.join('; ')], ['Licences', r.licenses]], 'lg-t data'), el('pre', { class: 'code' }, r.commands.join('\n')));
}

/** Claude token usage header above the experiment index (header metadata from exp_logs.json → token_usage). */
function renderUsage() {
  let root = document.getElementById('usage');
  if (!root) { root = el('section', { id: 'usage', class: 'lg-sec lg-usage', 'aria-labelledby': 'usage-h' }); $('index').before(root); }
  const open = root.querySelector('details')?.open ?? false;      // a language switch must not collapse the breakdown
  root.innerHTML = usageHtml(LOGS?.token_usage, t, getLang());
  if (open) root.querySelector('details')?.setAttribute('open', '');
}

function renderAll() { renderUsage(); renderLogs(); renderHandover(); }

/** Re-render on language change while keeping the reading position: anchor on the first element in view. */
function rerenderKeepingScroll() {
  // prefer the experiment the reader is looking at (first visible entry starting inside the viewport); content above it may
  // change height between languages (font metrics), so anchoring on an element above would move the entry being read
  const vis = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.height > 0 ? r : null; };
  const inView = [...document.querySelectorAll<HTMLElement>('.lg-exp')].find((e) => { const r = vis(e); return !!r && r.top >= 60 && r.top < window.innerHeight; });
  const probe = inView ?? [...document.querySelectorAll<HTMLElement>('.lg-exp, .lg-sec, .lg-sec section')].find((e) => { const r = vis(e); return !!r && r.bottom > 70; });
  const id = probe?.id; const off = probe ? probe.getBoundingClientRect().top : 0; const y = window.scrollY;
  renderAll();
  const again = id ? document.getElementById(id) : null;
  if (again) window.scrollTo(0, window.scrollY + again.getBoundingClientRect().top - off); else window.scrollTo(0, y);
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  const [lg, man, bi] = await Promise.allSettled([getJSON('exp_logs.json'), getJSON('manifest.json'), getJSON('build-info.json')]);
  if (lg.status === 'fulfilled') LOGS = lg.value as any; else loadErr = String(lg.reason);
  M = man.status === 'fulfilled' ? man.value : null; build = bi.status === 'fulfilled' ? bi.value : null;
  renderAll(); onLang(rerenderKeepingScroll);
  (window as any).__mimdt = { setLang, getLang, ready: true, filter, n: () => LOGS?.experiments.filter(visible).length ?? 0 };
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}
main();
