// Figure 1 (V5) — how the muscle twin is built and driven. ONE graph definition (groups, nodes, edges) shared by the homepage
// (public variant: capabilities, no tool names) and the technical report (report variant: tools, parameters, proposed lane).
// Nodes are HTML (text wraps inside its box, sizes in CSS px), laid out by CSS grid + container queries (wide / stacked / narrow
// chosen from the figure's own width, so a narrow report column gets the narrow layout). Connectors are an SVG layer routed from the
// measured node rectangles after layout, fonts and images (re-routed on resize and language change). Pure string generation, so the
// same markup is injected into the static index.html at build time (vite.config.ts) and hydrated at runtime.
type L2 = [string, string];
export type Variant = 'public' | 'report' | 'compact';
export interface MethodData {
  time?: number[]; knee?: number[]; act?: number[]; mri?: { img: string; ref: string }; diceVL?: number; nTets?: number;
  rms?: number; gate?: { n: number; N: number }; surf?: { on: string; off: string }; locator?: string;
  section?: { active: number[][][]; passive: number[][][]; femur: number[][][] }; frameKnee?: number;
}
type Node = { id: string; g: 'q1' | 'q2' | 'q3' | 'q4' | 'prop'; cls?: string; title: L2; lines?: L2[]; detail?: L2[]; inset?: 'mri' | 'loc' | 'q' | 'a' | 'arms' | 'surf' | 'big' | 'sec' };
type Edge = { a: string; b: string; kind?: 'eval' | 'ext' };

const GROUPS: { id: Node['g']; q: string; title: L2 }[] = [
  { id: 'q1', q: 'Q1', title: ['Individualized anatomy', '个体化解剖重建'] },
  { id: 'q2', q: 'Q2', title: ['Multimodal fusion and motion driving', '多模态融合与运动驱动'] },
  { id: 'q3', q: 'Q3', title: ['Muscle deformation', '肌肉形变'] },
  { id: 'q4', q: 'Q4', title: ['Validation and generalization', '验证与泛化'] },
];
const NODES: Node[] = [
  { id: 'mri', g: 'q1', inset: 'mri', title: ['MRI with expert labels', 'MRI 与专家标注'], lines: [['one public subject, right thigh', '一名公开受试者，右大腿']], detail: [['T1 Dixon, UM dataset (CC0)', 'T1 Dixon，UM 数据集（CC0）']] },
  { id: 'mesh', g: 'q1', inset: 'loc', title: ['Individual muscle mesh', '个体化肌肉网格'], lines: [['vastus lateralis from the expert labels', '股外侧肌取自专家标注'], ['attachments and fibre direction inferred', '附着区与纤维方向为推断']],
    detail: [['{tets} tetrahedra, h = 6 mm (Gmsh)', '{tets} 个四面体，h = 6 mm（Gmsh）'], ['contact-proxy patches, Laplace fibre field (no DTI)', '接触代理附着区，Laplace 纤维场（无 DTI）']] },
  { id: 'auto', g: 'q1', cls: 'mf-eval', title: ['Automatic segmentation', '自动分割'], lines: [['pretrained model, no training', '预训练模型，未训练']], detail: [['MuscleMap inference', 'MuscleMap 推断']] },
  { id: 'cmp', g: 'q1', cls: 'mf-eval', title: ['Overlap with expert labels', '与专家标注的重叠程度'], lines: [['vastus lateralis {dice} (Dice) · evaluation only', '股外侧肌 {dice}（Dice）· 仅用于评估']] },
  { id: 'rec', g: 'q2', title: ['UCI paired recording', 'UCI 同步记录'], lines: [['knee goniometer and sEMG, one trial, one clock', '膝关节测角仪与表面肌电，同一试次、同一时钟'], ['another person than the MRI subject', '与 MRI 受试者并非同一人']] },
  { id: 'q', g: 'q2', inset: 'q', title: ['Knee angle q(t)', '膝角 q(t)'] },
  { id: 'a', g: 'q2', inset: 'a', title: ['Activation proxy a(t)', '激活代理 a(t)'], lines: [['from vastus medialis EMG; the VL was not recorded', '来自股内侧肌肌电；股外侧肌未记录']],
    detail: [['band-pass, rectify, low-pass, peak-normalised, first-order dynamics', '带通、整流、低通、峰值归一化、一阶激活动力学']] },
  { id: 'oc', g: 'q2', cls: 'mf-ext', title: ['Separate example: squat from video', '独立示例：视频推导的深蹲'], lines: [['a third person; passive only (a = 0)', '第三人；仅被动（a = 0）']], detail: [['OpenCap inverse kinematics', 'OpenCap 逆运动学']] },
  { id: 'fem', g: 'q3', inset: 'arms', title: ['Offline muscle deformation', '离线肌肉形变计算'], lines: [['only the vastus lateralis deforms', '仅股外侧肌可变形'], ['identical skeletal motion in both runs', '两次计算的骨骼运动完全相同']],
    detail: [['ArtiSynth FEM: Mooney–Rivlin matrix + Blemker fibres', 'ArtiSynth 有限元：Mooney–Rivlin 基质 + Blemker 纤维'], ['compliant contact with femur and a rigid vastus intermedius', '与股骨及刚性股中间肌的柔性接触']] },
  { id: 'play', g: 'q4', inset: 'surf', title: ['Synchronized playback', '同步回放'], lines: [['muscle mesh and bones on one clock', '肌肉网格与骨骼同一时钟']], detail: [['int16 solver frames + bone transforms; no simulation in the browser', 'int16 求解帧 + 骨骼变换；浏览器内不做仿真']] },
  { id: 'res', g: 'q4', inset: 'big', title: ['Paired difference', '配对差异'], lines: [['peak vertex RMS after removing rigid motion', '去除整体刚体运动后的顶点均方根峰值']] },
  { id: 'ev', g: 'q4', cls: 'mf-evid', title: ['What has been checked', '已检查的内容'], lines: [['segmentation overlap (from Q1)', '分割重叠度（来自 Q1）'], ['frame quality gate: {gn} of {gN} frames', '帧级质量门：{gN} 帧中 {gn} 帧'], ['same-person validation: planned', '同一受试者验证：计划中']],
    detail: [['dt / mesh sensitivity 0.28 / 1.3 mm (E20)', '时间步 / 网格敏感性 0.28 / 1.3 mm（E20）']] },
];
const PROPOSED: Node[] = [
  { id: 'p1', g: 'prop', cls: 'mf-prop', title: ['Same-subject video + sEMG (MVC)', '同一受试者视频 + 表面肌电（MVC）'], lines: [['dynamometer, one trigger', '测力计，共享触发']] },
  { id: 'p2', g: 'prop', cls: 'mf-prop', title: ['Ultrasound VL thickness and pennation', '超声测量股外侧肌厚度与羽状角'], lines: [['held-out validation reference', '留出的验证参考']] },
  { id: 'p3', g: 'prop', cls: 'mf-prop', title: ['Subject-held-out evaluation', '受试者留出评估'], lines: [['pre-registered acceptance criteria', '预注册的验收标准']] },
];
const EDGES: Edge[] = [
  { a: 'mri', b: 'mesh' }, { a: 'mri', b: 'auto', kind: 'eval' }, { a: 'auto', b: 'cmp', kind: 'eval' },
  { a: 'rec', b: 'q' }, { a: 'rec', b: 'a' },
  { a: 'mesh', b: 'fem' }, { a: 'q', b: 'fem' }, { a: 'a', b: 'fem' }, { a: 'oc', b: 'fem', kind: 'ext' },
  { a: 'fem', b: 'play' }, { a: 'play', b: 'res' },
];
const CAP: Record<'public' | 'report', { h: L2; body: L2 }> = {
  public: { h: ['Figure 1. How the muscle twin is built and driven.', '图 1. 肌肉孪生如何构建与驱动。'],
    body: ['Anatomy (Q1) and the recorded movement (Q2) come from different people and meet in one offline muscle computation. The same knee motion is computed twice, with the activation proxy and with activation switched off (Q3). Q4 collects what has been checked. Automatic segmentation is only compared with the expert labels; it does not build the simulated muscle.',
      '解剖（Q1）与记录的运动（Q2）来自不同个体，在同一次离线肌肉计算中汇合。同一膝关节运动计算两次：一次使用激活代理，一次关闭激活（Q3）。Q4 汇总已经检查的内容。自动分割仅与专家标注比较，不用于构建仿真肌肉。'] },
  report: { h: ['Figure 1. Method: what runs, and what is only evaluated or proposed.', '图 1. 方法：实际运行、仅用于评估与拟议的部分。'],
    body: ['Same graph as on the homepage, with tools and parameters. Solid arrows are implemented data flow; dashed arrows are evaluation only; the dotted node is a separate passive example; the dashed lane is proposed and has not been run.',
      '与主页为同一张图，并给出工具与参数。实线箭头为已实现的数据流；虚线箭头仅用于评估；点线节点为独立的被动示例；虚线泳道为拟议内容，尚未运行。'] },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function spark(t: number[] | undefined, v: number[] | undefined, lo: number, hi: number, cls: string) {
  if (!t?.length || !v?.length) return '';
  const W = 200, H = 44, T = t[t.length - 1] - t[0] || 1;
  const pts = t.map((ti, i) => `${(((ti - t[0]) / T) * W).toFixed(1)},${(H - 2 - ((v[i] - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`).join(' ');
  return `<svg class="mf-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${cls}" points="${pts}"/></svg>`;
}

export function methodFigureHTML(lang: 'en' | 'zh', d: MethodData, variant: Variant = 'public', root = './'): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]);
  const fill = (s: string) => s.replace('{tets}', d.nTets ? d.nTets.toLocaleString('en-US') : '—').replace('{dice}', d.diceVL ? d.diceVL.toFixed(2) : '—')
    .replace('{gn}', d.gate ? String(d.gate.n) : '—').replace('{gN}', d.gate ? String(d.gate.N) : '—');
  const D = root + 'demo-data/';
  const inset = (n: Node) => {
    switch (n.inset) {
      case 'mri': return d.mri ? `<div class="mf-in mf-in-mri"><img src="${D}${d.mri.img}" width="176" height="182" alt=""><img class="mf-ov" src="${D}${d.mri.ref}" width="176" height="182" alt=""></div>` : '';
      case 'loc': return d.locator ? `<div class="mf-in mf-in-loc plate"><img src="${D}${d.locator}" width="900" height="470" alt=""></div>` : '';
      case 'q': return `<div class="mf-in mf-in-sp">${spark(d.time, d.knee, Math.min(...(d.knee ?? [0])), Math.max(...(d.knee ?? [1])), 'mf-sp-q')}</div>`;
      case 'a': return `<div class="mf-in mf-in-sp">${spark(d.time, d.act, 0, 1, 'mf-sp-a')}</div>`;
      case 'sec': {                                            // mid-belly section of the shown frame: activation on (solid) vs off (dashed)
        const S = d.section; if (!S) return '';
        const all = [...S.active, ...S.passive, ...S.femur].flat(); const xs = all.map((q) => q[0]), zs = all.map((q) => q[1]);
        const x0 = Math.min(...xs) - 3, x1 = Math.max(...xs) + 3, z0 = Math.min(...zs) - 3, z1 = Math.max(...zs) + 3;
        const path = (Ls: number[][][]) => Ls.map((Lp) => 'M' + Lp.map((q) => `${(q[1] - z0).toFixed(1)},${(x1 - q[0]).toFixed(1)}`).join('L') + 'Z').join('');
        return `<figure class="mf-in mf-in-sec"><svg viewBox="0 0 ${(z1 - z0).toFixed(1)} ${(x1 - x0).toFixed(1)}" aria-hidden="true"><path class="mf-sec-b" d="${path(S.femur)}"/>` +
          `<path class="mf-sec-off" d="${path(S.passive)}"/><path class="mf-sec-on" d="${path(S.active)}"/></svg>` +
          `<figcaption data-mf-label>${esc(L(['mid-belly section at {knee}°: on (solid) vs off (dashed)', '肌腹中部截面（{knee}°）：开（实线）与关（虚线）']).replace('{knee}', d.frameKnee != null ? d.frameKnee.toFixed(1) : '—'))}</figcaption></figure>`;
      }
      case 'arms': return `<div class="mf-arms"><span class="mf-arm mf-on" data-mf-label>${esc(L(['activation on: a(t)', '激活开：a(t)']))}</span><span class="mf-arm mf-off" data-mf-label>${esc(L(['activation off: a = 0 (control)', '激活关：a = 0（对照）']))}</span></div>`;
      case 'surf': return d.surf ? `<div class="mf-in mf-in-surf plate"><figure><img src="${D}${d.surf.on}" width="560" height="1160" alt=""><figcaption data-mf-label>${esc(L(['on', '开']))}</figcaption></figure><figure><img src="${D}${d.surf.off}" width="560" height="1160" alt=""><figcaption data-mf-label>${esc(L(['off', '关']))}</figcaption></figure></div>` : '';
      case 'big': return `<div class="mf-big" data-mf-label><strong>${d.rms != null ? d.rms.toFixed(1) : '—'} mm</strong></div>`;
      default: return '';
    }
  };
  const node = (n: Node) => {
    const lines = [...(n.lines ?? []), ...(variant === 'report' ? n.detail ?? [] : [])];
    return `<div class="mf-n mf-n-${n.id}${n.cls ? ' ' + n.cls : ''}" data-mf="${n.id}">${n.inset && n.inset !== 'arms' && n.inset !== 'big' && n.inset !== 'sec' ? inset(n) : ''}<div class="mf-tx"><span class="mf-t" data-mf-title>${esc(fill(L(n.title)))}</span>` +
      lines.map((l, i) => `<span class="mf-l${i >= (n.lines?.length ?? 0) ? ' mf-det' : ''}" data-mf-label>${esc(fill(L(l)))}</span>`).join('') + (n.inset === 'arms' || n.inset === 'big' ? inset(n) : '') + '</div>' +
      (n.id === 'fem' ? inset({ ...n, inset: 'sec' }) : '') + '</div>';
  };
  const group = (g: typeof GROUPS[number]) => `<section class="mf-g mf-${g.id}" data-mf-group="${g.id}" aria-label="${esc(g.q + ' ' + L(g.title))}"><h3 class="mf-gt" data-mf-title><span class="mf-q">${g.q}</span> ${esc(L(g.title))}</h3>` +
    (g.id === 'q2' ? `<p class="mf-note" data-mf-label>${esc(L(['Cross-subject transfer: motion and EMG come from another person than the MRI.', '跨受试者迁移：运动与肌电来自 MRI 受试者以外的另一人。']))}</p>` : '') +
    `<div class="mf-body">${NODES.filter((n) => n.g === g.id).map(node).join('')}</div></section>`;
  const prop = variant === 'report' ? `<section class="mf-g mf-prop-lane" data-mf-group="prop" aria-label="${esc(L(['Proposed, not run', '拟议，尚未运行']))}"><h3 class="mf-gt" data-mf-title>${esc(L(['Proposed, not run: prospective validation', '拟议，尚未运行：前瞻性验证']))}</h3><div class="mf-body">${PROPOSED.map(node).join('')}</div></section>` : '';
  const c = CAP[variant === 'report' ? 'report' : 'public'];
  return `<div class="mf mf-${variant}" data-variant="${variant}" data-lang="${lang}"><svg class="mf-wires" aria-hidden="true"></svg>${GROUPS.map(group).join('')}${prop}</div>` +
    `<figcaption class="mf-cap"><b id="mf-cap-h-${variant}" data-mf-cap-h>${esc(L(c.h))}</b> <span>${esc(L(c.body))}</span></figcaption>`;
}

// ------------------------------------------------------------------ compact Figure 3 (homepage): only what runs, real thumbnails
const C_NODES: { id: string; title: L2; sub?: L2; th?: 'mri' | 'seg' | 'geo' | 'q' | 'a' | 'out' }[] = [
  { id: 'mri', th: 'mri', title: ['MRI', 'MRI'], sub: ['one public subject', '一名公开受试者'] },
  { id: 'seg', th: 'seg', title: ['Anatomical segmentation', '解剖分割'], sub: ['expert reference labels', '专家参考标注'] },
  { id: 'geo', th: 'geo', title: ['Individualized geometry', '个体化几何'], sub: ['vastus lateralis mesh, attachments, fibres', '股外侧肌网格、附着区、纤维'] },
  { id: 'q', th: 'q', title: ['Joint motion q(t)', '关节运动 q(t)'], sub: ['recorded knee angle (transferred recording)', '记录的膝角（迁移记录）'] },
  { id: 'a', th: 'a', title: ['Activation a(t)', '激活 a(t)'], sub: ['from vastus medialis EMG (proxy)', '来自股内侧肌肌电（代理）'] },
  { id: 'fem', title: ['Biomechanical model', '生物力学模型'], sub: ['finite elements, offline', '有限元，离线计算'] },
  { id: 'out', th: 'out', title: ['Muscle deformation x(t)', '肌肉形变 x(t)'], sub: ['simulated, played back in the browser', '仿真结果，在浏览器中回放'] },
];
const C_EDGES: Edge[] = [{ a: 'mri', b: 'seg' }, { a: 'seg', b: 'geo' }, { a: 'geo', b: 'fem' }, { a: 'q', b: 'fem' }, { a: 'a', b: 'fem' }, { a: 'fem', b: 'out' }];
const C_ROLES: Record<string, L2> = { geo: ['defines the spatial model', '定义空间模型'], q: ['moving boundary conditions', '运动边界条件'], a: ['drives the active fibres', '驱动主动纤维'] };
export function compactMethodHTML(lang: 'en' | 'zh', d: MethodData, root = './'): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]); const D = root + 'demo-data/';
  const th = (k?: string) => {
    if (k === 'mri' && d.mri) return `<div class="mc-th mc-th-mri"><img src="${D}${d.mri.img}" width="176" height="182" alt=""></div>`;
    if (k === 'seg' && d.mri) return `<div class="mc-th mc-th-mri"><img src="${D}${d.mri.img}" width="176" height="182" alt=""><img class="mf-ov" src="${D}${d.mri.ref}" width="176" height="182" alt=""></div>`;
    if (k === 'geo' && d.locator) return `<div class="mc-th mc-th-wide plate"><img src="${D}${d.locator}" width="900" height="470" alt=""></div>`;
    if (k === 'q') return `<div class="mc-th mc-th-sp">${spark(d.time, d.knee, Math.min(...(d.knee ?? [0])), Math.max(...(d.knee ?? [1])), 'mf-sp-q')}</div>`;
    if (k === 'a') return `<div class="mc-th mc-th-sp">${spark(d.time, d.act, 0, 1, 'mf-sp-a')}</div>`;
    if (k === 'out' && d.surf) return `<div class="mc-th mc-th-out plate"><img src="${D}${d.surf.on}" width="560" height="1160" alt=""></div>`;
    return '';
  };
  const node = (n: typeof C_NODES[number]) => `<div class="mc-n mc-n-${n.id}" data-mf="${n.id}">${th(n.th)}<div class="mf-tx"><span class="mf-t" data-mf-title>${esc(L(n.title))}</span>` +
    (n.sub ? `<span class="mf-l" data-mf-label>${esc(L(n.sub))}</span>` : '') + (C_ROLES[n.id] ? `<span class="mc-role" data-mf-label>→ ${esc(L(C_ROLES[n.id]))}</span>` : '') +
    (n.id === 'fem' ? `<span class="mc-arm mf-on" data-mf-label>${esc(L(['EMG-driven active FEM: a(t)', '肌电驱动主动有限元：a(t)']))}</span><span class="mc-arm mf-off" data-mf-label>${esc(L(['Passive FEM: a(t) = 0', '被动有限元：a(t) = 0']))}</span>` : '') + '</div></div>';
  const cap = L(['Figure 3. Method. Individualized anatomy defines the spatial model, recorded joint motion moves the boundaries, and an EMG-derived activation proxy drives the active fibres; the same offline FEM model is solved again with a(t) = 0 (passive FEM). MRI-derived anatomy with transferred motion and EMG recordings.',
    '图 3. 方法。个体化解剖定义空间模型，记录的关节运动驱动边界，由肌电得到的激活代理驱动主动纤维；同一离线有限元模型在 a(t) = 0 时再次求解（被动有限元）。基于 MRI 的解剖，结合迁移的运动与肌电记录。']);
  return `<div class="mf mf-compact" data-variant="compact" data-lang="${lang}"><svg class="mf-wires" aria-hidden="true"></svg><div class="mc-g" data-mf-group="all">${C_NODES.map(node).join('')}</div></div>` +
    `<figcaption class="mf-cap"><b id="mf-cap-h-compact" data-mf-cap-h>${esc(cap.split(/(?<=\.)\s/)[0])}</b> <span>${esc(cap.split(/(?<=\.)\s/).slice(1).join(' '))}</span></figcaption>`;
}

// ------------------------------------------------------------------ connector routing (runtime)
type R = { l: number; t: number; r: number; b: number; cx: number; cy: number };
function routeAll(fig: HTMLElement, edges: Edge[] = EDGES) {
  const host = fig.querySelector<HTMLElement>('.mf'); const svg = fig.querySelector<SVGSVGElement>('.mf-wires'); if (!host || !svg) return;
  const o = host.getBoundingClientRect(); if (!o.width) return;
  const rect = (e: Element): R => { const b = e.getBoundingClientRect(); const l = b.left - o.left, t = b.top - o.top, r = b.right - o.left, bb = b.bottom - o.top; return { l, t, r, b: bb, cx: (l + r) / 2, cy: (t + bb) / 2 }; };
  const nodes = new Map<string, R>(); host.querySelectorAll<HTMLElement>('[data-mf]').forEach((n) => nodes.set(n.dataset.mf!, rect(n)));
  const all = [...nodes.entries()];
  const blocked = (x1: number, y1: number, x2: number, y2: number, skip: string[]) => all.some(([id, q]) => !skip.includes(id) &&
    Math.max(x1, x2) > q.l + 1 && Math.min(x1, x2) < q.r - 1 && Math.max(y1, y2) > q.t + 1 && Math.min(y1, y2) < q.b - 1);
  const paths: string[] = []; let railL = 0, railR = 0;
  const clampY = (y: number, q: R) => Math.min(Math.max(y, q.t + 14), q.b - 14);
  for (const e of edges) {
    const A = nodes.get(e.a), B = nodes.get(e.b); if (!A || !B) continue;
    let d = '';
    if (B.l >= A.r + 6) {                                  // target to the right: horizontal, elbow in the gap
      const yS = clampY(B.cy, A), yE = clampY(yS, B);
      if (Math.abs(yS - yE) < 1) { if (!blocked(A.r, yS, B.l, yS, [e.a, e.b])) d = `M${A.r},${yS} H${B.l - 3}`; }
      else { const xm = (A.r + B.l) / 2; if (!blocked(A.r, A.cy, xm, A.cy, [e.a, e.b]) && !blocked(xm, Math.min(A.cy, yE), xm, Math.max(A.cy, yE), [e.a, e.b]) && !blocked(xm, yE, B.l, yE, [e.a, e.b])) d = `M${A.r},${A.cy} H${xm} V${yE} H${B.l - 3}`; }
    } else if (B.t >= A.b + 6) {                           // target below: vertical, elbow in the gap
      const ol = Math.max(A.l, B.l), or = Math.min(A.r, B.r);
      if (or - ol > 28) { const x = (ol + or) / 2; d = `M${x},${A.b} V${B.t - 3}`; }
      else { const ym = (A.b + B.t) / 2; d = `M${A.cx},${A.b} V${ym} H${B.cx} V${B.t - 3}`; }
      const xs = or - ol > 28 ? (ol + or) / 2 : A.cx;
      if (blocked(xs, A.b, xs, (A.b + B.t) / 2, [e.a, e.b]) || blocked(B.cx, (A.b + B.t) / 2, B.cx, B.t, [e.a, e.b])) d = '';
    }
    if (!d) {                                              // obstructed: rail inside the source group's padding strip, then into the target's side
      const right = e.kind === 'ext'; const k = right ? railR++ : railL++;
      const G = rect(host.querySelector(`[data-mf="${e.a}"]`)!.closest('[data-mf-group]')!);
      const x = right ? G.r - 5 - 4 * k : G.l + 5 + 4 * k; const y2 = clampY(B.t + 22, B);
      d = right ? `M${A.r},${A.cy} H${x} V${y2} H${B.r + 3}` : `M${A.l},${A.cy} H${x} V${y2} H${B.l - 3}`;
    }
    paths.push(`<path class="mf-e${e.kind ? ' mf-e-' + e.kind : ''}" d="${d}" marker-end="url(#mf-ah)"/>`);
  }
  svg.setAttribute('viewBox', `0 0 ${o.width.toFixed(1)} ${o.height.toFixed(1)}`); svg.setAttribute('width', String(o.width)); svg.setAttribute('height', String(o.height));
  svg.innerHTML = `<defs><marker id="mf-ah" markerWidth="9" markerHeight="9" refX="7.5" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path class="mf-ahp" d="M0,0 L8,4 L0,8 z"/></marker></defs>${paths.join('')}`;
  host.dataset.routed = String(paths.length);
}

const observers = new WeakMap<HTMLElement, ResizeObserver>();
/** render (or hydrate) the figure into host and route connectors once layout, fonts and images are ready; re-route on resize */
export function mountMethodFigure(host: HTMLElement, lang: 'en' | 'zh', data: MethodData, opt: { variant?: Variant; root?: string } = {}) {
  const v = opt.variant ?? 'public';
  host.innerHTML = v === 'compact' ? compactMethodHTML(lang, data, opt.root ?? './') : methodFigureHTML(lang, data, v, opt.root ?? './');
  const go = () => routeAll(host, v === 'compact' ? C_EDGES : EDGES);
  go(); requestAnimationFrame(go);
  (document as any).fonts?.ready?.then(go);
  host.querySelectorAll('img').forEach((im) => { if (!(im as HTMLImageElement).complete) im.addEventListener('load', go, { once: true }); });
  if (!observers.has(host) && typeof ResizeObserver === 'function') { const ro = new ResizeObserver(go); ro.observe(host); observers.set(host, ro); }
}
export const METHOD_GRAPH = { GROUPS, NODES, PROPOSED, EDGES, C_NODES, C_EDGES };
/** figure data from the published JSON (figure1.json, facts.json, evidence.json); used by the pages AND by the build (static HTML) */
export function methodData(f1: any, facts: any, ev: any): MethodData {
  const tr = f1?.trace; const pg = ev?.promotion;
  return { time: tr?.time_s, knee: tr?.knee_deg, act: tr?.activation, mri: { img: 'mri/axial_08_img.png', ref: 'mri/axial_08_ref.png' }, diceVL: facts?.dice_vl, nTets: 10855,
    rms: f1?.rigid_aligned_rms_mm, gate: pg ? { n: pg.n_admissible_frames, N: pg.n_frames } : undefined, surf: { on: 'figure1/active.webp', off: 'figure1/passive.webp' }, locator: 'figure1/locator.webp',
    section: f1?.section?.contours_mm ? { active: f1.section.contours_mm.active, passive: f1.section.contours_mm.passive, femur: f1.section.contours_mm.femur } : undefined, frameKnee: f1?.knee_deg };
}
