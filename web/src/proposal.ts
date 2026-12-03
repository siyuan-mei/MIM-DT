import './site.css';
import './proposal.css';
import { initI18n, mountSwitch, onLang, t, getLang, setLang, registerDict } from './i18n';
import { el, fmt, getJSON } from './data';
import { PROPOSAL, Block, L2, LEGACY_ANCHORS } from './proposal_content';
import { en as ppEn, zh as ppZh, ROLE_KEYS } from './locales/proposal';

registerDict(ppEn, ppZh);

let F: any = {}; let P: any = null;
const $ = (id: string) => document.getElementById(id)!;
const zh = () => getLang() === 'zh';
const pick = (en: string, z: string) => (zh() ? z : en);
function fill(s: string) { return s.replace(/\{f:(\w+):(\d)\}/g, (_, k, d) => (typeof F[k] === 'number' ? fmt(F[k], +d) : '—')); }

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

// ---------------------------------------------------------------- architecture diagram (offline build vs online path)
function arch(): HTMLElement {
  type Box = { x: number; y: number; w: number; h: number; cls: string; lines: string[] };
  const B: Box[] = []; const E: string[] = [];
  const box = (x: number, y: number, w: number, h: number, cls: string, en: string[], z: string[]) => { const b = { x, y, w, h, cls, lines: zh() ? z : en }; B.push(b); return b; };
  const arrow = (d: string, dash = false) => E.push(`<path class="me${dash ? ' dash' : ''}" d="${d}" ${dash ? '' : 'marker-end="url(#pp-ah)"'}/>`);
  const rowY = (i: number) => 66 + i * 62, H = 48;
  // offline rows: input → processing → asset
  const rows: [string[], string[], string[], string[], string[], string[], string[], string[]][] = [
    [['MRI (± CT)'], ['MRI（± CT）'], ['pretrained segmentation', '+ expert refinement'], ['预训练分割', '+ 专家修正'], ['surfaces · tets · fibre prior', 'attachment patches'], ['表面 · 四面体 · 纤维先验', '附着区域'], ['independent expert', 'contours, landmarks'], ['独立专家轮廓', '标志点']],
    [['calibrated', 'multi-view video'], ['标定的', '多视角视频'], ['2-D keypoints (confidence)', '→ triangulation → IK'], ['二维关键点（置信度）', '→ 三角化 → 逆运动学'], ['q(t), bone transforms', 'T_b(t) [rad, m]'], ['q(t)、骨骼变换', 'T_b(t) [rad, m]'], ['marker mocap', '(same session)'], ['标记点动作捕捉', '（同次采集）']],
    [['sEMG + trigger'], ['表面肌电 + 触发'], ['QC · filters · notch', '→ excitation e(t)'], ['质控 · 滤波 · 陷波', '→ 兴奋 e(t)'], ['activation a(t) ∈ [0, 1]', 'common timeline [s]'], ['激活 a(t) ∈ [0, 1]', '统一时间轴 [s]'], ['dynamometer torque', 'MVC'], ['测力计力矩', 'MVC']]];
  rows.forEach((r, i) => {
    const y = rowY(i);
    box(24, y, 140, H, 'obs', r[0], r[1]); box(188, y, 196, H, 'ref', r[2], r[3]); box(408, y, 196, H, 'inf', r[4], r[5]);
    box(880, y, 156, H, 'val', r[6], r[7]);
    arrow(`M164,${y + H / 2} L186,${y + H / 2}`); arrow(`M384,${y + H / 2} L406,${y + H / 2}`); arrow(`M604,${y + H / 2} L626,${y + H / 2}`);
    arrow(`M880,${y + H / 2} L${i === 0 ? 604 : 604},${y + H / 2}`, true);
  });
  const fem = box(628, rowY(0), 210, rowY(2) + H - rowY(0), 'sim', ['FEM state generation', 'over the observed (q, a)', 'domain — one model variant', '(tets, fibres, a(t), q(t))'], ['有限元状态生成', '覆盖观测到的 (q, a) 域', '——单一模型变体', '（四面体、纤维、a(t)、q(t)）']);
  const yS = rowY(3);
  const store = box(628, yS, 210, H, 'out', ['validated lookup / reduced', 'model + state store [m]'], ['经验证的查表 / 降阶', '模型 + 状态库 [m]']);
  box(880, yS, 156, H, 'val', ['ultrasound thickness,', 'multi-pose MRI'], ['超声厚度、', '多体位 MRI']);
  box(408, yS, 196, H, 'chk', ['withheld-state test,', 'covered domain, error'], ['留出状态测试、', '覆盖域、误差']);
  arrow(`M${fem.x + fem.w / 2},${fem.y + fem.h} L${fem.x + fem.w / 2},${yS - 2}`);
  arrow(`M880,${yS + H / 2} L840,${yS + H / 2}`, true); arrow(`M604,${yS + H / 2} L626,${yS + H / 2}`, true);
  // online lane
  const yO = 352;
  const o0 = box(24, yO, 180, 54, 'obs', ['pose q(t), activation a(t)', '(clip timeline)'], ['姿态 q(t)、激活 a(t)', '（片段时间轴）']);
  const o1 = box(228, yO, 210, 54, 'out', ['state lookup / playback', '(covered domain only)'], ['状态查表 / 回放', '（仅覆盖域内）']);
  const o2 = box(462, yO, 200, 54, 'inf', ['bone transforms +', 'deformed muscle surface'], ['骨骼变换 +', '形变后的肌肉表面']);
  const o3 = box(686, yO, 190, 54, 'sim', ['WebGL render', 'poster / video fallback'], ['WebGL 渲染', '海报图 / 视频回退']);
  [[o0, o1], [o1, o2], [o2, o3]].forEach(([a, b]) => arrow(`M${a.x + a.w},${yO + 27} L${b.x - 2},${yO + 27}`));
  arrow(`M${store.x + store.w / 2},${store.y + H} L${store.x + store.w / 2},326 L${o1.x + o1.w / 2},326 L${o1.x + o1.w / 2},${yO - 2}`);
  const lane = (y: number, h: number, en: string, z: string) => `<rect class="pp-lane" x="8" y="${y}" width="1044" height="${h}" rx="6"/><text class="pp-lane-t" x="20" y="${y + 17}">${zh() ? z : en}</text>`;
  const txt = (b: Box) => {
    const n = b.lines.length, lh = 14, y0 = b.y + b.h / 2 - ((n - 1) * lh) / 2 + 4;
    return b.lines.map((s, i) => `<text x="${b.x + b.w / 2}" y="${y0 + i * lh}" text-anchor="middle">${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`).join('');
  };
  const svg = `<svg viewBox="0 0 1060 432" role="img" aria-label="${pick('System architecture: offline build and online playback', '系统架构：离线构建与在线回放')}">` +
    `<defs><marker id="pp-ah" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 z" fill="#8a857c"/></marker></defs>` +
    lane(30, 286, 'OFFLINE BUILD · per subject, HPC', '离线构建 · 每名受试者，HPC') + lane(330, 92, 'ONLINE · browser playback, no simulation or inference', '在线 · 浏览器回放，不做仿真或推断') +
    `<text class="pp-col" x="94" y="60" text-anchor="middle">${pick('observed inputs', '观测输入')}</text><text class="pp-col" x="286" y="60" text-anchor="middle">${pick('processing', '处理')}</text>` +
    `<text class="pp-col" x="506" y="60" text-anchor="middle">${pick('model assets', '模型资产')}</text><text class="pp-col" x="733" y="60" text-anchor="middle">${pick('mechanics', '力学')}</text>` +
    `<text class="pp-col" x="958" y="60" text-anchor="middle">${pick('validation (held out)', '验证（留出）')}</text>` +
    E.join('') + B.map((b) => `<g class="mn ${b.cls}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="4"/>${txt(b)}</g>`).join('') + '</svg>';
  const d = el('div', { class: 'arch-svg pp-arch' }); d.innerHTML = svg; return d;
}

// ---------------------------------------------------------------- plan
function gantt(): HTMLElement {
  const d = el('div', { class: 'gantt pp-gantt' }); if (!P?.poc) { d.append(el('p', { class: 'muted' }, t('pp.b.na'))); return d; }
  const poc = P.poc; const W = 1060, lab = 380, wk = poc.weeks, sx = (W - lab - 30) / wk, rh = 28; const cp = new Set(poc.critical_path);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const g = [`<svg viewBox="0 0 ${W} ${poc.wps.length * rh + 44}" role="img" aria-label="${esc(t('pp.plan.wp'))}">`];
  for (let w = 0; w <= wk; w += 2) g.push(`<line x1="${lab + w * sx}" x2="${lab + w * sx}" y1="0" y2="${poc.wps.length * rh}" class="gl"/><text x="${lab + w * sx}" y="${poc.wps.length * rh + 16}" class="gt" text-anchor="middle">${t('pp.g.w')}${w}</text>`);
  poc.wps.forEach((w: any, i: number) => {
    const title = t(`pp.poc.${w[0]}.t`); const short = title.length > 46 ? title.slice(0, 45) + '…' : title;
    g.push(`<text x="0" y="${i * rh + 18}" class="gn"><title>${esc(title)}</title>${w[0]} · ${esc(short)}</text>`);
    g.push(`<rect x="${lab + (w[3] - 1) * sx}" y="${i * rh + 6}" width="${(w[4] - w[3] + 1) * sx}" height="${rh - 12}" rx="3" class="${cp.has(w[0]) ? 'gb cp' : 'gb'}${w[7] && /ethics|approval/i.test(w[7]) ? ' ext' : ''}"/>`);
  });
  g.push(`<rect x="${lab}" y="${poc.wps.length * rh + 28}" width="12" height="9" class="gb cp"/><text x="${lab + 16}" y="${poc.wps.length * rh + 36}" class="gt">${esc(t('pp.g.cp'))}</text>`);
  g.push(`<rect x="${lab + 130}" y="${poc.wps.length * rh + 28}" width="12" height="9" class="gb ext"/><text x="${lab + 146}" y="${poc.wps.length * rh + 36}" class="gt">${esc(t('pp.g.ext'))}</text>`);
  g.push('</svg>'); d.innerHTML = g.join(''); return d;
}

function planTable(): HTMLElement {
  if (!P?.poc) return el('p', { class: 'muted' }, t('pp.b.na'));
  const h = ['wp', 'weeks', 'out', 'acc', 'dep', 'rec'].map((k) => el('th', {}, t(`pp.plan.${k}`)));
  const rows = P.poc.wps.map((w: any) => el('tr', {}, el('td', {}, el('b', {}, w[0]), ' ', t(`pp.poc.${w[0]}.t`)), el('td', {}, `${w[3]}–${w[4]}`),
    el('td', {}, t(`pp.poc.${w[0]}.out`)), el('td', {}, t(`pp.poc.${w[0]}.acc`)),
    el('td', {}, [w[2].length ? w[2].join(', ') : '', t(`pp.poc.${w[0]}.dep`)].filter((x: string) => x && x !== '—').join(' · ') || '—'),
    el('td', {}, t(`pp.poc.${w[0]}.rec`))));
  return el('div', { class: 'table-wrap', id: 'plan-table' }, el('table', { class: 'data pp-plan' }, el('thead', {}, el('tr', {}, ...h)), el('tbody', {}, ...rows)));
}

function budget(): HTMLElement {
  const d = el('div', { id: 'budget-tables', class: 'pp-budget' });
  if (!P?.poc) { d.append(el('p', { class: 'muted' }, t('pp.b.na'))); return d; }
  const poc = P.poc; const k = (x: number) => `${fmt(x / 1000, 0)}k`;
  const roles = Object.entries(poc.person_weeks as Record<string, number>).map(([r, v]) => {
    const i = ROLE_KEYS.indexOf(r); return el('tr', {}, el('td', {}, i >= 0 ? t(`pp.b.r${i}`) : r), el('td', {}, fmt(v, 1)));
  });
  const people = el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, t('pp.b.role')), el('th', {}, t('pp.b.pw')))),
    el('tbody', {}, ...roles, el('tr', {}, el('td', {}, el('b', {}, t('pp.b.total'))), el('td', {}, el('b', {}, fmt(poc.person_weeks_total, 1))))));
  const c = poc.compute;
  const comp = el('table', { class: 'data' }, el('tbody', {},
    el('tr', {}, el('td', {}, t('pp.b.cpu')), el('td', {}, fmt(c.cpu_core_h_fem_states, 0))),
    el('tr', {}, el('td', {}, t('pp.b.gpu')), el('td', {}, fmt(c.gpu_h_segmentation_and_optional_tests, 0))),
    el('tr', {}, el('td', {}, t('pp.b.storage')), el('td', {}, fmt(c.storage_TB, 1)))));
  const b = poc.budget_EUR; const lv = ['low', 'expected', 'high'];
  const direct = (x: any) => x.pilot_acquisition_direct + x.annotation_expert_direct + x.compute_direct;
  const row = (label: string, f: (x: any) => number, strong = false) => el('tr', {}, el('td', {}, strong ? el('b', {}, label) : label), ...lv.map((l) => el('td', {}, strong ? el('b', {}, k(f(b[l]))) : k(f(b[l])))));
  const cost = el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, t('pp.b.cat')), el('th', {}, t('pp.b.low')), el('th', {}, t('pp.b.exp')), el('th', {}, t('pp.b.high')))),
    el('tbody', {}, row(t('pp.b.personnel'), (x) => x.personnel_internal), row(t('pp.b.direct'), direct), row(t('pp.b.cont'), (x) => x.contingency_15pct), row(t('pp.b.sum'), (x) => x.total, true)));
  const r = P.assumptions?.rates_EUR ?? {}; const rng = (a?: number[]) => (a ? `${fmt(a[0], a[0] < 1 ? 2 : 0)}–${fmt(a[2], a[2] < 1 ? 2 : 0)}` : '—');
  d.append(el('div', { class: 'pp-bgrid' },
    el('div', {}, el('h4', {}, t('pp.b.people')), el('div', { class: 'table-wrap' }, people)),
    el('div', {}, el('h4', {}, t('pp.b.compute')), el('div', { class: 'table-wrap' }, comp), el('h4', {}, t('pp.b.cost')), el('div', { class: 'table-wrap' }, cost))),
  el('p', { class: 'small muted' }, t('pp.b.assume', { mri: rng(r.mri_exam), lab: rng(r.lab_session), exp: rng(r.expert_hour), fte: rng(r.researcher_FTE_month), cpu: rng(r.cpu_core_hour) })));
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
  if ('svg' in b) return b.svg === 'arch' ? arch() : gantt();
  if ('dyn' in b) return b.dyn === 'plan' ? planTable() : budget();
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
  for (const s of PROPOSAL) root.append(el('section', { id: s.id, class: 'prop-sec' }, el('h2', {}, el('span', { class: 'sn' }, s.num), ' ', ...tx(s.title)), ...s.blocks.map(block)));
  $('toc').replaceChildren(el('div', { class: 'toc-t' }, t('pp.toc')), ...PROPOSAL.map((s) => el('a', { href: `#${s.id}`, class: /^q\d/.test(s.id) ? 'toc-q' : '' }, `${s.num} · ${zh() ? s.title.zh : s.title.en}`)));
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
  render(); onLang(render);
  window.addEventListener('hashchange', goHash);
  (window as any).__mimdt = { setLang, getLang, ready: true };
  goHash();
}
main();
