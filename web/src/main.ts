import './style.css';
import { AnatomyExplorer } from './anatomy';
import { MriInspector } from './mri';
import { MotionViewer } from './motion';
import { DeformLab } from './deform';
import { webglAvailable } from './viewer';
import { DATA, el, fmt, getJSON, provenanceBadge } from './data';

const $ = (id: string) => document.getElementById(id)!;

function table(headers: string[], rows: (string | number | HTMLElement)[][], cls = 'data') {
  return el('div', { class: 'table-wrap' }, el('table', { class: cls }, el('thead', {}, el('tr', {}, ...headers.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c instanceof HTMLElement ? c : String(c))))))));
}

function statusBadge(s: string) { return el('span', { class: `status st-${s.split(' ')[0]}` }, s); }

function overview(m: any) {
  const o = m.overview;
  $('overview-body').replaceChildren(
    el('h1', {}, 'MIM-DT · Multimodal Individualized Muscle Digital Twin'),
    el('p', { class: 'subtitle' }, o.full_title, el('br'), el('span', { class: 'zh' }, o.title_zh)),
    el('p', { class: 'lede' }, o.summary),
    el('div', { class: 'cards' }, ...o.key_results.map((k: any) => el('div', { class: 'card' }, el('div', { class: 'big' }, k.value), el('div', {}, k.label),
      el('div', { class: 'muted small' }, k.evidence)))),
    el('h3', {}, 'System architecture (what actually runs)'), el('div', { class: 'arch', html: o.architecture_svg }),
    el('h3', {}, 'Implementation status'), table(['Stage', 'Status', 'Evidence / note'], o.status.map((s: any) => [s.stage, statusBadge(s.status), s.note])),
    el('p', {}, el('a', { href: m.repro.repository }, 'Source code on GitHub'), ' · ', el('a', { href: m.repro.repository + '/tree/main/docs' }, 'Technical documentation'),
      ' · ', el('a', { href: m.repro.repository + '/blob/main/docs/research_log.md' }, 'Research log')));
}

function validation(m: any) {
  const v = m.validation; const box = $('validation-body'); box.replaceChildren();
  for (const blk of v.blocks) {
    box.append(el('h3', {}, blk.title, ' ', el('span', { class: `evidence ev-${blk.evidence[0]}` }, blk.evidence)));
    if (blk.text) box.append(el('p', {}, blk.text));
    if (blk.table) box.append(table(blk.table.headers, blk.table.rows));
    if (blk.figure) box.append(el('figure', {}, el('img', { src: DATA + blk.figure, alt: blk.title, loading: 'lazy' }), blk.caption ? el('figcaption', {}, blk.caption) : null));
    if (blk.download) box.append(el('p', { class: 'small' }, 'Download: ', ...blk.download.map((d: string) => el('a', { href: DATA + d, download: '' }, d.split('/').pop() + ' '))));
  }
  const perf = el('p', { class: 'small', id: 'live-perf' }, 'Live rendering performance in this browser: measuring…');
  box.append(el('h3', {}, 'Browser performance (this device)'), perf);
}

function findings(m: any) {
  const box = $('findings-body'); box.replaceChildren();
  for (const f of m.findings) {
    const rows: [string, string][] = [['Problem investigated', f.problem], ['Selected method', f.method], ['Input → output', f.io], ['Why this method', f.why],
      ['What was implemented', f.implemented], ['What was observed', f.observed], ['Evidence', f.evidence], ['Remaining limitation', f.limitation], ['Future solution', f.future]];
    box.append(el('details', { class: 'rq', open: f.rq === 'RQ1' }, el('summary', {}, el('strong', {}, `${f.rq} · ${f.title}`), ' ', el('span', { class: `evidence ev-${f.category[0]}` }, f.category)),
      el('ul', { class: 'qs' }, ...f.questions.map((q: string) => el('li', {}, q))),
      el('table', { class: 'kv wide' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', { html: v })))),
      el('p', {}, el('a', { href: m.repro.repository + '/blob/main/' + f.doc }, 'Detailed technical document →'))));
  }
}

function limitations(m: any) {
  const L = m.limitations;
  $('limitations-body').replaceChildren(el('ul', { class: 'limits' }, ...L.items.map((x: any) => el('li', {}, el('strong', {}, x.title + ': '), x.text))),
    el('h3', {}, 'Minimum acquisition protocol for a fully individualized twin'), table(['Measurement', 'Why it is needed', 'Priority'], L.acquisition.map((a: any) => [a.what, a.why, a.priority])));
}

function repro(m: any) {
  const r = m.repro;
  $('repro-body').replaceChildren(table(['Item', 'Value'], [['Repository', el('a', { href: r.repository }, r.repository)], ['Version', r.version], ['Source commit', r.commit],
    ['Website build', r.build_time], ['Containers', r.containers.join('; ')], ['Datasets', r.datasets.join('; ')], ['Models', r.models.join('; ')], ['Licenses', r.licenses]]),
    el('pre', { class: 'code' }, r.commands.join('\n')));
  $('footer').replaceChildren(el('span', {}, `MIM-DT ${r.version} · commit ${r.commit.slice(0, 7)} · built ${r.build_time} · `),
    el('a', { href: r.repository }, 'GitHub'), el('span', {}, ' · Source publicly viewable, All Rights Reserved; third-party data/models under their own licenses. Research prototype — not a medical device.'));
}

function fallback(m: any, reason: string) {
  for (const id of ['anatomy-body', 'motion-body', 'deform-body']) {
    const fig = m.fallback_figures[id];
    $(id).replaceChildren(el('div', { class: 'notice warn' }, `Interactive 3-D view unavailable (${reason}). Showing real rendered outputs instead.`),
      ...(fig ? [el('img', { src: DATA + fig, alt: id, class: 'fallback' })] : []));
  }
}

async function main() {
  let m: any;
  try { m = await getJSON('manifest.json'); } catch (e) { $('overview-body').replaceChildren(el('p', {}, 'Failed to load demo data: ' + e)); return; }
  try { const b = await getJSON('build-info.json'); m.repro.commit = b.commit; m.repro.build_time = b.build_time + ' (GitHub Actions)'; } catch { /* local build: data-export info */ }
  overview(m); validation(m); findings(m); limitations(m); repro(m);
  $('anatomy-lede').replaceChildren('Individual surfaces reconstructed from the MRI case (', provenanceBadge(['published_reference', 'image_derived']), ') and from the fully automatic MuscleMap prediction (', provenanceBadge('model_inferred'), '). Rotate, zoom, pan; click a structure for its properties.');
  $('deform-intro').innerHTML = m.deformation_intro;
  const mri = new MriInspector($('mri-body'), () => anat?.info ?? {});
  mri.load().catch((e) => $('mri-body').append(el('p', { class: 'notice warn' }, 'MRI slices failed to load: ' + e)));
  let anat: AnatomyExplorer | null = null;
  if (!webglAvailable()) { fallback(m, 'WebGL not supported'); return; }
  try {
    anat = new AnatomyExplorer($('anatomy-body')); await anat.load();
  } catch (e) { fallback(m, String(e)); return; }
  const motion = new MotionViewer($('motion-body'), anat);
  motion.load(m).catch((e) => $('motion-body').append(el('p', { class: 'notice warn' }, 'Motion data failed to load (anatomy explorer remains available): ' + e)));
  const lab = new DeformLab($('deform-body'));
  const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { io.disconnect(); lab.load().catch((e) => $('deform-body').append(el('p', { class: 'notice warn' }, 'Deformation data failed to load: ' + e))); } });
  io.observe($('deform-body'));
  // live performance estimate: render time per frame while the user interacts (not a claim about other devices)
  setInterval(() => {
    const ms = anat!.viewer.meanFrameMs(); const gl = anat!.viewer.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info'); const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown GPU';
    const p = document.getElementById('live-perf');
    if (p && isFinite(ms)) p.textContent = `Live: ${fmt(ms, 2)} ms CPU-side submit time per rendered frame (renderer: ${gpu}; ${anat!.viewer.renderer.info.render.triangles.toLocaleString()} triangles last frame). Interact with the anatomy explorer to update.`;
  }, 2000);
}

main();
