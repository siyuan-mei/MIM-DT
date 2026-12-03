// Figure 2 — what actually runs. One diagram definition shared by the homepage and the technical report.
// Two layouts (wide / narrow) of the same nodes and edges. Text is real SVG text (selectable); small insets are real data
// (MRI slice with expert labels, recorded q(t) and a(t) of the shown cycle). Proposed extensions are drawn only when
// `proposed` is set, in their own dashed lane, never connected to the implemented data flow.
type L2 = [string, string];
type Node = { id: string; w: [number, number, number, number]; n: [number, number, number, number]; cls: string; title: L2; lines?: L2[]; inset?: 'mri' | 'q' | 'a' };
type Edge = { a: string; b: string; cls?: string; label?: L2; side?: 'r' | 'b' | 'l' | 't'; to?: 'l' | 't' | 'r' | 'b' };
export interface MethodData { time?: number[]; knee?: number[]; act?: number[]; mri?: { img: string; ref: string }; diceVL?: number; nTets?: number }

const NODES: Node[] = [
  { id: 'mri', w: [20, 52, 180, 104], n: [16, 64, 328, 92], cls: 'm-obs', inset: 'mri', title: ['MRI + expert labels', 'MRI + 专家标注'], lines: [['T1 Dixon, one subject', 'T1 Dixon，单一受试者'], ['(UM dataset, CC0)', '（UM 数据集，CC0）']] },
  { id: 'mesh', w: [228, 52, 180, 104], n: [16, 176, 328, 62], cls: 'm-inf', title: ['Subject surface → tetrahedra', '受试者表面 → 四面体'], lines: [['VL from the reference labels', 'VL 取自参考标注'], ['{tets} tets, h = 6 mm', '{tets} 个四面体，h = 6 mm']] },
  { id: 'att', w: [436, 52, 176, 104], n: [16, 258, 328, 62], cls: 'm-inf', title: ['Attachments + fibre prior', '附着区 + 纤维先验'], lines: [['contact-proxy patches', '接触代理附着区'], ['Laplace field (no DTI)', 'Laplace 场（无 DTI）']] },
  { id: 'mm', w: [20, 176, 180, 50], n: [16, 340, 156, 58], cls: 'm-ref', title: ['MuscleMap (automatic)', 'MuscleMap（自动）'], lines: [['pretrained, no training', '预训练，未训练']] },
  { id: 'cmp', w: [228, 176, 180, 50], n: [188, 340, 156, 58], cls: 'm-val', title: ['vs expert labels', '与专家标注比较'], lines: [['VL Dice {dice} · evaluation only', 'VL Dice {dice} · 仅用于评估']] },
  { id: 'gon', w: [20, 274, 150, 50], n: [16, 444, 156, 50], cls: 'm-obs', title: ['Goniometer', '测角仪'], lines: [['UCI subject N1', 'UCI 受试者 N1']] },
  { id: 'q', w: [196, 274, 212, 50], n: [188, 444, 156, 50], cls: 'm-obs', inset: 'q', title: ['knee angle q(t)', '膝角 q(t)'] },
  { id: 'emg', w: [20, 342, 150, 50], n: [16, 512, 156, 50], cls: 'm-obs', title: ['VM sEMG', '股内侧肌表面肌电'], lines: [['same trial, synchronized', '同一试次，同步']] },
  { id: 'a', w: [196, 342, 212, 50], n: [188, 512, 156, 50], cls: 'm-inf', inset: 'a', title: ['e(t) → activation proxy a(t)', 'e(t) → 激活代理 a(t)'] },
  { id: 'bnd', w: [436, 274, 176, 50], n: [16, 588, 156, 58], cls: 'm-inf', title: ['moving boundaries', '运动边界'], lines: [['bones + femur/VI contact', '骨骼 + 股骨/股中间肌接触']] },
  { id: 'sw', w: [436, 342, 176, 50], n: [188, 588, 156, 58], cls: 'm-sw', title: ['active fibres: a(t)', '主动纤维：a(t)'], lines: [['control: a ≡ 0', '对照：a ≡ 0']] },
  { id: 'fem', w: [648, 52, 214, 340], n: [16, 672, 328, 92], cls: 'm-sim', title: ['ArtiSynth, offline', 'ArtiSynth，离线'],
    lines: [['FEM of the VL only', '仅 VL 有限元'], ['Mooney–Rivlin matrix', 'Mooney–Rivlin 基质'], ['+ Blemker fibres', '+ Blemker 纤维'], ['compliant femur/VI contact', '柔性股骨/股中间肌接触'], ['same q(t) for both runs:', '两次计算 q(t) 相同：'], ['run A: a(t) · run B: a ≡ 0', '计算 A：a(t) · 计算 B：a ≡ 0']] },
  { id: 'play', w: [898, 52, 202, 150], n: [16, 790, 328, 62], cls: 'm-out', title: ['Playback (browser)', '回放（浏览器）'], lines: [['bone transforms T_b(t)', '骨骼变换 T_b(t)'], ['+ VL surface x(t)', '+ VL 表面 x(t)'], ['one clock, no simulation', '同一时钟，不做仿真']] },
  { id: 'fig', w: [898, 236, 202, 60], n: [16, 878, 328, 46], cls: 'm-out', title: ['Figure 1 · 3D demo', '图 1 · 三维演示'] },
  { id: 'oc', w: [20, 420, 388, 44], n: [16, 950, 328, 58], cls: 'm-ext', title: ['OpenCap video, a third person → IK q(t)', 'OpenCap 视频（第三人）→ 逆运动学 q(t)'], lines: [['separate passive example (a ≡ 0)', '独立的被动示例（a ≡ 0）']] },
];
const PROPOSED: Node[] = [
  { id: 'p1', w: [20, 512, 260, 60], n: [16, 1062, 328, 52], cls: 'm-prop', title: ['same-subject video + sEMG (MVC)', '同一受试者视频 + 表面肌电（MVC）'], lines: [['+ dynamometer, one trigger', '+ 测力计，共享触发']] },
  { id: 'p2', w: [300, 512, 260, 60], n: [16, 1124, 328, 52], cls: 'm-prop', title: ['ultrasound VL thickness / pennation', '超声 VL 厚度 / 羽状角'], lines: [['held-out validation reference', '留出的验证参考']] },
  { id: 'p3', w: [580, 512, 260, 60], n: [16, 1186, 328, 52], cls: 'm-prop', title: ['subject-held-out evaluation', '受试者留出评估'], lines: [['N subjects, preregistered criteria', 'N 名受试者，预注册标准']] },
  { id: 'p4', w: [860, 512, 240, 60], n: [16, 1248, 328, 52], cls: 'm-prop', title: ['surrogate / reduced model', '代理 / 降阶模型'], lines: [['only inside a validated domain', '仅在已验证域内']] },
];
const EDGES: Edge[] = [
  { a: 'mri', b: 'mesh' }, { a: 'mesh', b: 'att' }, { a: 'att', b: 'fem', label: ['geometry', '几何'] },
  { a: 'mri', b: 'mm', side: 'b', to: 't', cls: 'm-e-eval' }, { a: 'mm', b: 'cmp', cls: 'm-e-eval' },
  { a: 'gon', b: 'q' }, { a: 'emg', b: 'a' }, { a: 'q', b: 'bnd' }, { a: 'a', b: 'sw' },
  { a: 'bnd', b: 'fem' }, { a: 'sw', b: 'fem' }, { a: 'fem', b: 'play', label: ['x(t) per frame', '逐帧 x(t)'] }, { a: 'play', b: 'fig', side: 'b', to: 't' },
  { a: 'oc', b: 'fem', cls: 'm-e-ext' },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function spark(x: number, y: number, w: number, h: number, t: number[], v: number[], lo: number, hi: number, cls: string) {
  if (!t?.length) return '';
  const T = t[t.length - 1] - t[0] || 1;
  const pts = t.map((ti, i) => `${(x + ((ti - t[0]) / T) * w).toFixed(1)},${(y + h - ((v[i] - lo) / (hi - lo)) * h).toFixed(1)}`).join(' ');
  return `<polyline class="${cls}" points="${pts}"/>`;
}

export function methodFigure(lang: 'en' | 'zh', data: MethodData, opt: { narrow?: boolean; proposed?: boolean; root?: string } = {}): string {
  const L = (p: L2) => (lang === 'zh' ? p[1] : p[0]);
  const fill = (s: string) => s.replace('{tets}', data.nTets ? data.nTets.toLocaleString('en-US') : '—').replace('{dice}', data.diceVL ? data.diceVL.toFixed(2) : '—');
  const nodes = [...NODES, ...(opt.proposed ? PROPOSED : [])];
  const box = (n: Node) => (opt.narrow ? n.n : n.w);
  const at = Object.fromEntries(nodes.map((n) => [n.id, box(n)]));
  const W = opt.narrow ? 360 : 1120; const H = opt.narrow ? (opt.proposed ? 1316 : 1024) : (opt.proposed ? 586 : 480);
  const root = opt.root ?? './'; const mid = `m-ah-${opt.narrow ? 'n' : 'w'}${opt.proposed ? 'p' : ''}`;   // unique per layout (a hidden SVG's marker would not render)
  const g: string[] = [];
  // lanes (wide) / section labels
  if (!opt.narrow) {
    g.push(`<rect class="m-lane" x="8" y="22" width="618" height="214" rx="6"/><text class="m-lane-t" x="20" y="40">${esc(L(['ANATOMY · one MRI subject', '解剖 · 一名 MRI 受试者']))}</text>`);
    g.push(`<rect class="m-lane" x="8" y="246" width="618" height="160" rx="6"/><text class="m-lane-t" x="20" y="264">${esc(L(['SIGNALS · UCI subject N1 (q and EMG measured together; another person)', '信号 · UCI 受试者 N1（q 与肌电同步测量；另一人）']))}</text>`);
    g.push(`<text class="m-lane-t" x="648" y="40">${esc(L(['MECHANICS', '力学']))}</text><text class="m-lane-t" x="898" y="40">${esc(L(['PLAYBACK', '回放']))}</text>`);
    if (opt.proposed) g.push(`<rect class="m-lane m-lane-prop" x="8" y="484" width="1104" height="96" rx="6"/><text class="m-lane-t" x="20" y="502">${esc(L(['PROPOSED, NOT RUN · prospective validation (technical report)', '拟议，未运行 · 前瞻性验证（技术报告）']))}</text>`);
  } else {
    const lab = (y: number, s: L2) => g.push(`<text class="m-lane-t" x="16" y="${y}">${esc(L(s))}</text>`);
    lab(52, ['ANATOMY · one MRI subject', '解剖 · 一名 MRI 受试者']); lab(432, ['SIGNALS · UCI subject N1 (another person)', '信号 · UCI 受试者 N1（另一人）']);
    lab(664, ['MECHANICS', '力学']); lab(782, ['PLAYBACK', '回放']); lab(942, ['SEPARATE EXAMPLE', '独立示例']);
    if (opt.proposed) lab(1052, ['PROPOSED, NOT RUN', '拟议，未运行']);
  }
  // edges (drawn first, under boxes)
  const port = (b: number[], s: string) => s === 'r' ? [b[0] + b[2], b[1] + b[3] / 2] : s === 'l' ? [b[0], b[1] + b[3] / 2] : s === 'b' ? [b[0] + b[2] / 2, b[1] + b[3]] : [b[0] + b[2] / 2, b[1]];
  for (const e of EDGES) {
    const A = at[e.a], B = at[e.b]; if (!A || !B) continue;
    let d: string;
    if (opt.narrow) {
      // vertical flow: bottom → top, elbows through the gap
      const sameRow = Math.abs(A[1] - B[1]) < 4;
      if (sameRow) { const [x1, y1] = port(A, 'r'), [x2, y2] = port(B, 'l'); d = `M${x1},${y1} L${x2 - 2},${y2}`; }
      else { const [x1, y1] = port(A, 'b'), [x2, y2] = port(B, 't'); const ym = y2 - 8; d = `M${x1},${y1} L${x1},${ym} L${x2},${ym} L${x2},${y2 - 2}`; }
    } else {
      const [x1, y1] = port(A, e.side ?? 'r'); const [x2, y2] = port(B, e.to ?? 'l');
      if (e.side === 'b' && e.to === 't') d = `M${x1},${y1} L${x1},${(y1 + y2) / 2} L${x2},${(y1 + y2) / 2} L${x2},${y2 - 2}`;
      else if (e.a === 'oc') d = `M${x1},${y1} L${630},${y1} L${630},${B[1] + B[3] - 20} L${x2 - 2},${B[1] + B[3] - 20}`;
      else { const yy = Math.min(Math.max(y1, B[1] + 14), B[1] + B[3] - 14); d = Math.abs(yy - y1) < 1 ? `M${x1},${y1} L${x2 - 2},${yy}` : `M${x1},${y1} L${(x1 + x2) / 2},${y1} L${(x1 + x2) / 2},${yy} L${x2 - 2},${yy}`; }
    }
    g.push(`<path class="m-e ${e.cls ?? ''}" d="${d}" marker-end="url(#${mid})"/>`);
    if (e.label && !opt.narrow) { const [x1, y1] = port(A, e.side ?? 'r'); g.push(`<text class="m-el" x="${x1 + 6}" y="${y1 - 6}">${esc(L(e.label))}</text>`); }
  }
  // nodes
  for (const n of nodes) {
    const [x, y, w, h] = box(n); const lines = (n.lines ?? []).map((l) => fill(L(l)));
    const hasInset = !!n.inset; const ix = x + 8, iw = n.inset === 'mri' ? (opt.narrow ? 74 : 64) : 0;
    g.push(`<g class="m-n ${n.cls}" data-node="${n.id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>`);
    const tx = x + (n.inset === 'mri' ? iw + 16 : 10);
    const titleY = n.inset === 'q' || n.inset === 'a' ? y + 16 : y + 20;
    g.push(`<text class="m-t" x="${tx}" y="${titleY}">${esc(fill(L(n.title)))}</text>`);
    lines.forEach((s, i) => g.push(`<text class="m-l" x="${tx}" y="${titleY + 17 + i * 15}">${esc(s)}</text>`));
    if (hasInset && n.inset === 'mri' && data.mri) {
      const ih = iw * 182 / 176, iy = y + (h - ih) / 2;
      g.push(`<image href="${root}demo-data/${data.mri.img}" x="${ix}" y="${iy}" width="${iw}" height="${ih}" preserveAspectRatio="xMidYMid meet"/>`);
      g.push(`<image href="${root}demo-data/${data.mri.ref}" x="${ix}" y="${iy}" width="${iw}" height="${ih}" opacity="0.55" preserveAspectRatio="xMidYMid meet"/>`);
    }
    if (n.inset === 'q' && data.knee) g.push(spark(x + 10, y + 24, w - 20, h - 30, data.time!, data.knee, Math.min(...data.knee), Math.max(...data.knee), 'm-sp-q'));
    if (n.inset === 'a' && data.act) g.push(spark(x + 10, y + 24, w - 20, h - 30, data.time!, data.act, 0, 1, 'm-sp-a'));
    g.push('</g>');
  }
  const aria = L(['Method: one MRI subject gives the VL tetrahedral mesh, attachment patches and fibre prior; automatic MuscleMap segmentation is only compared with expert labels. A different person\'s synchronized goniometer and VM sEMG give the knee angle q(t) and an activation proxy a(t). q(t) moves the bones and contact boundaries, a(t) drives the active fibres; the same offline ArtiSynth solve is run twice, with a(t) and with a set to zero. Bone transforms and the solved VL surface are played back together in the browser. An OpenCap video of a third person gives a separate passive example.',
    '方法：一名 MRI 受试者提供 VL 四面体网格、附着区与纤维先验；自动 MuscleMap 分割仅与专家标注比较。另一人的同步测角仪与股内侧肌表面肌电给出膝角 q(t) 与激活代理 a(t)。q(t) 驱动骨骼与接触边界，a(t) 驱动主动纤维；同一离线 ArtiSynth 求解运行两次：使用 a(t) 与令 a 为零。骨骼变换与求解得到的 VL 表面在浏览器中同步回放。第三人的 OpenCap 视频给出独立的被动示例。']);
  return `<svg class="mfig${opt.narrow ? ' mfig-n' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><marker id="${mid}" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 z" class="m-ahp"/></marker></defs>${g.join('')}</svg>`;
}

/** mount both layouts; CSS shows the one that fits (no JS resize logic) */
export function mountMethodFigure(host: HTMLElement, lang: 'en' | 'zh', data: MethodData, opt: { proposed?: boolean; root?: string } = {}) {
  host.innerHTML = `<div class="mfig-wide">${methodFigure(lang, data, { ...opt })}</div><div class="mfig-narrow">${methodFigure(lang, data, { ...opt, narrow: true })}</div>`;
}
