import './site.css';
import { initI18n, mountSwitch, onLang, t, getLang, setLang } from './i18n';
import { el, fmt, getJSON } from './data';
import { PROPOSAL, Block, L2 } from './proposal_content';

let F: any = {}; let P: any = null;
const $ = (id: string) => document.getElementById(id)!;
const tx = (l: L2) => fill(getLang() === 'zh' ? l.zh : l.en);
function fill(s: string) { return s.replace(/\{f:(\w+):(\d)\}/g, (_, k, d) => (typeof F[k] === 'number' ? fmt(F[k], +d) : '—')); }

function arch(): HTMLElement {
  const col = (x: number, title: string, items: string[], cls: string) => `<g class="mn ${cls}"><rect x="${x}" y="40" width="150" height="${30 + items.length * 34}" rx="4"/>` +
    `<text x="${x + 75}" y="30" text-anchor="middle" class="ah">${title}</text>` + items.map((s, i) => `<text x="${x + 75}" y="${70 + i * 34}" text-anchor="middle">${s}</text>`).join('') + '</g>';
  const zh = getLang() === 'zh';
  const cols: [string, string[], string][] = [
    [zh ? '观测输入' : 'Observed inputs', zh ? ['MRI', '多视角视频', '表面肌电', '测力计', '超声'] : ['MRI', 'multi-view video', 'sEMG', 'dynamometer', 'ultrasound'], 'obs'],
    [zh ? '预处理' : 'Preprocessing', zh ? ['转换 + 核对', '标定 + 关键点', '滤波 + 陷波', '同步触发', '质量控制'] : ['conversion + checks', 'calibration + keypoints', 'filters + notch', 'trigger sync', 'quality control'], 'ref'],
    [zh ? '中间变量' : 'Intermediate variables', zh ? ['标签图、网格', '体坐标系、路径', '关节状态 q(t)', '激活 a(t)', '四面体 + 纤维'] : ['labels, meshes', 'body frames, paths', 'joint state q(t)', 'activation a(t)', 'tets + fibres'], 'inf'],
    [zh ? '核心模块' : 'Core modules', zh ? ['分割 + 重建', '个体化（TPS）', '逆运动学 / 正运动学', '肌电驱动力模型', '几何 / 有限元形变'] : ['segmentation + surfaces', 'personalization (TPS)', 'IK / FK', 'EMG-driven force', 'geometric / FEM deformation'], 'sim'],
    [zh ? '输出' : 'Outputs', zh ? ['个体化解剖', '肌肉-肌腱长度、力臂', '肌肉力', '三维形变', '网页孪生'] : ['individual anatomy', 'MTU length, moment arm', 'muscle force', '3-D deformation', 'web twin'], 'out'],
    [zh ? '验证参考' : 'Validation references', zh ? ['专家标注', '影像标志点', '动作捕捉', '测力计力矩', '超声 / 多体位 MRI'] : ['expert labels', 'image landmarks', 'motion capture', 'dynamometer moments', 'ultrasound / multi-pose MRI'], 'val']];
  const svg = `<svg viewBox="0 0 1060 260" role="img">${cols.map((c, i) => col(10 + i * 175, c[0], c[1], c[2])).join('')}` +
    [0, 1, 2, 3].map((i) => `<path class="me" d="M${160 + i * 175},120 L${185 + i * 175},120" marker-end="url(#ap)"/>`).join('') +
    `<path class="me dash" d="M${185 + 5 * 175 - 25},120 L${160 + 4 * 175},120"/><text x="980" y="250" text-anchor="middle" class="gt">${zh ? '物理约束：刚性骨骼、关节限位、近不可压缩、附着' : 'physical constraints: rigid bones, joint limits, near-incompressibility, attachments'}</text>` +
    `<defs><marker id="ap" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 z" fill="#8a857c"/></marker></defs></svg>`;
  const d = el('div', { class: 'arch-svg' }); d.innerHTML = svg; return d;
}

function gantt(): HTMLElement {
  const d = el('div', { class: 'gantt' }); if (!P) return d;
  const poc = P.poc; const W = 1060, lab = 320, wk = poc.weeks, sx = (W - lab - 40) / wk, rh = 28; const cp = new Set(poc.critical_path);
  const g = [`<svg viewBox="0 0 ${W} ${poc.wps.length * rh + 34}">`];
  for (let w = 0; w <= wk; w += 2) g.push(`<line x1="${lab + w * sx}" x2="${lab + w * sx}" y1="0" y2="${poc.wps.length * rh}" class="gl"/><text x="${lab + w * sx}" y="${poc.wps.length * rh + 16}" class="gt" text-anchor="middle">${t('s5.w')}${w}</text>`);
  poc.wps.forEach((w: any, i: number) => {
    g.push(`<text x="0" y="${i * rh + 18}" class="gn">${w[0]} · ${t('poc.' + w[0])}</text>`);
    g.push(`<rect x="${lab + (w[3] - 1) * sx}" y="${i * rh + 6}" width="${(w[4] - w[3] + 1) * sx}" height="${rh - 12}" rx="3" class="${cp.has(w[0]) ? 'gb cp' : 'gb'}${w[0] === 'P4' ? ' ext' : ''}"/>`);
    g.push(`<text x="${lab + w[4] * sx + 6}" y="${i * rh + 18}" class="gt">${w[2].length ? '← ' + w[2].join(', ') : ''}</text>`);
  });
  g.push(`</svg>`); d.innerHTML = g.join(''); return d;
}

function block(b: Block): HTMLElement | string {
  if ('p' in b) return el('p', {}, tx(b.p));
  if ('h' in b) return el('h3', {}, tx(b.h));
  if ('list' in b) return el('ul', {}, ...b.list.map((x) => el('li', {}, tx(x))));
  if ('eq' in b) return el('div', { class: 'eq' }, el('code', {}, b.eq), b.note ? el('div', { class: 'small muted' }, tx(b.note)) : '');
  if ('table' in b) return el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ...b.table.head.map((h) => el('th', {}, tx(h))))),
    el('tbody', {}, ...b.table.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, tx(c))))))));
  if ('svg' in b) return b.svg === 'arch' ? arch() : gantt();
  if ('compare' in b) { const c = b.compare;
    return el('div', { class: 'cmp' }, el('h3', {}, tx(c.title)), el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, tx(c.a)), el('th', {}, tx(c.b)))),
      el('tbody', {}, ...c.rows.map(([k, a, bb]) => el('tr', {}, el('th', {}, tx(k)), el('td', {}, tx(a)), el('td', {}, tx(bb))))))),
      el('p', {}, el('b', {}, t('prop.choice') + ' '), tx(c.choice)), el('p', {}, el('b', {}, t('prop.experiment') + ' '), tx(c.experiment))); }
  return '';
}

function render() {
  const root = $('prop-root');
  root.querySelectorAll('section').forEach((s) => s.remove());
  for (const s of PROPOSAL) root.append(el('section', { id: s.id, class: 'prop-sec' }, el('h2', {}, el('span', { class: 'sn' }, s.num), ' ', tx(s.title)), ...s.blocks.map(block)));
  $('toc').replaceChildren(el('div', { class: 'toc-t' }, t('prop.toc')), ...PROPOSAL.map((s) => el('a', { href: `#${s.id}` }, `${s.num} · ${tx(s.title)}`)));
  $('foot-root').replaceChildren(el('p', {}, t('foot.licence')), el('p', { class: 'small muted' }, t('prop.note')));
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  try { F = await getJSON('facts.json'); } catch { F = {}; }
  try { P = await getJSON('planning.json'); } catch { P = null; }
  render(); onLang(render);
  (window as any).__mimdt = { setLang, getLang, ready: true };
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
main();
