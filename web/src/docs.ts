import './site.css';
import { initI18n, mountSwitch, onLang, t, getLang, setLang } from './i18n';
import { DATA, el, getJSON } from './data';

const $ = (id: string) => document.getElementById(id)!;
const GH = 'https://github.com/siyuan-mei/MIM-DT/blob/main/';
let M: any = null; let build: any = null;

const DOCS: [string, string][] = [['docs/00_project_overview.md', 'docs.d.overview'], ['docs/01_anatomical_reconstruction.md', 'docs.d.rq1'], ['docs/02_multimodal_fusion.md', 'docs.d.rq2'],
  ['docs/03_muscle_deformation.md', 'docs.d.rq3'], ['docs/04_validation_generalization.md', 'docs.d.rq4'], ['docs/research_log.md', 'docs.d.log'], ['docs/implementation_status.md', 'docs.d.status'],
  ['docs/data_provenance.md', 'docs.d.prov'], ['docs/data_availability.md', 'docs.d.avail'], ['docs/literature_review.md', 'docs.d.lit'], ['docs/limitations_and_future_work.md', 'docs.d.limits'],
  ['docs/project_management.md', 'docs.d.pm'], ['docs/environment_setup.md', 'docs.d.env'], ['docs/web_demo.md', 'docs.d.web'], ['THIRD_PARTY_NOTICES.md', 'docs.d.third']];
// displayed experiment → code → data → output → documentation
const TRACE: [string, string, string, string, string][] = [
  ['docs.t.seg', 'scripts/02_musclemap_infer.py, 03_benchmark_segmentation.py', 'UM MRI (CC0)', 'results/metrics/segmentation_benchmark.csv', 'docs/01_anatomical_reconstruction.md'],
  ['docs.t.mesh', 'scripts/04_reconstruct_meshes.py, src/mimdt/meshing.py', 'UM labels + STL', 'results/metrics/mesh_qa.csv', 'docs/01_anatomical_reconstruction.md'],
  ['docs.t.reg', 'scripts/05_register_bones_tps.py', 'MRI meshes + Rajagopal bones', 'results/personalization/registration.json', 'docs/02_multimodal_fusion.md'],
  ['docs.t.osim', 'scripts/07_opensim_personalize_motion.py', 'OpenCap trial, UCI goniometer', 'results/motion/opensim_report.json', 'docs/02_multimodal_fusion.md'],
  ['docs.t.emg', 'scripts/10_emg_activation.py', 'UCI EMG (CC BY 4.0)', 'results/motion/emg_report.json', 'docs/02_multimodal_fusion.md'],
  ['docs.t.geo', 'scripts/09_geometric_deformation.py, src/mimdt/boundary.py', 'VL surface + OpenSim FK', 'results/deformation/geometric_model.json', 'docs/03_muscle_deformation.md'],
  ['docs.t.fem', 'src/artisynth/mimdt/*.java, scripts/08a–08e', 'VL tets (Gmsh)', 'results/deformation/fem_summary.json', 'docs/03_muscle_deformation.md'],
  ['docs.t.web', 'scripts/06, 11–14; web/', 'all of the above', 'web/public/demo-data/', 'docs/web_demo.md']];

function table(head: string[], rows: (string | HTMLElement)[][]) {
  return el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))))));
}
const link = (p: string) => el('a', { href: GH + p.split(',')[0].trim().replace(/\*.*$/, '').replace(/–.*$/, '') }, p);

function render() {
  $('en-only').textContent = getLang() === 'zh' ? t('report.en_only') : '';
  $('doc-list').replaceChildren(el('ul', { class: 'doclist' }, ...DOCS.map(([p, k]) => el('li', {}, el('a', { href: GH + p }, p), ' — ', t(k)))));
  const commit = build?.commit ?? M?.repro?.commit ?? '';
  $('trace-root').replaceChildren(table([t('docs.t.h1'), t('docs.t.h2'), t('docs.t.h3'), t('docs.t.h4'), t('docs.t.h5')],
    TRACE.map(([k, code, data, out, doc]) => [t(k), link(code), data, link(out), link(doc)])),
    el('p', { class: 'small muted' }, t('docs.t.commit', { c: String(commit).slice(0, 7) })));
  if (!M) return;
  $('status-root').replaceChildren(table(['Stage', 'Status', 'Evidence / note'], M.overview.status.map((s: any) => [s.stage, el('span', { class: `status st-${s.status.split(' ')[0]}` }, s.status), s.note])));
  const v = $('validation-root'); v.replaceChildren();
  for (const blk of M.validation.blocks) {
    v.append(el('h3', {}, blk.title, ' ', el('span', { class: 'small muted' }, `(${blk.evidence})`)));
    if (blk.text) v.append(el('p', {}, blk.text));
    if (blk.table) v.append(table(blk.table.headers, blk.table.rows));
    if (blk.figure) v.append(el('figure', { class: 'fig' }, el('img', { src: DATA + blk.figure, alt: blk.title, loading: 'lazy' }), blk.caption ? el('figcaption', {}, blk.caption) : ''));
    if (blk.download) v.append(el('p', { class: 'small' }, ...blk.download.map((d: string) => el('a', { href: DATA + d, download: '' }, d.split('/').pop() + ' '))));
  }
  $('findings-root').replaceChildren(...M.findings.map((f: any) => el('details', { class: 'rq' }, el('summary', {}, el('b', {}, `${f.rq} · ${f.title}`), ` (${f.category})`),
    el('table', { class: 'kv wide' }, ...[['Problem', f.problem], ['Method', f.method], ['Input → output', f.io], ['Why', f.why], ['Implemented', f.implemented], ['Observed', f.observed],
      ['Evidence', f.evidence], ['Limitation', f.limitation], ['Future', f.future]].map(([a, b]) => el('tr', {}, el('th', {}, a), el('td', { html: b })))),
    el('p', {}, el('a', { href: GH + f.doc }, f.doc)))));
  $('limits-root').replaceChildren(el('ul', {}, ...M.limitations.items.map((x: any) => el('li', {}, el('b', {}, x.title + ': '), x.text))));
  const r = M.repro;
  $('repro-root').replaceChildren(table(['Item', 'Value'], [['Repository', el('a', { href: r.repository }, r.repository)], ['Commit', String(commit)], ['Containers', r.containers.join('; ')],
    ['Datasets', r.datasets.join('; ')], ['Models', r.models.join('; ')], ['Licences', r.licenses]]), el('pre', { class: 'code' }, r.commands.join('\n')));
  $('foot-root').replaceChildren(el('p', {}, t('foot.licence')));
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  try { M = await getJSON('manifest.json'); } catch { M = null; }
  try { build = await getJSON('build-info.json'); } catch { build = null; }
  render(); onLang(render);
  (window as any).__mimdt = { setLang, getLang, ready: true };
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
main();
