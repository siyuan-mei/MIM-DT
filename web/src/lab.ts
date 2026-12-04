// Muscle deformation laboratory: precomputed states only (no live FEM, no invented bulging, no interpolation).
import * as THREE from 'three';
import { Viewer } from './viewer';
import { DATA, el, fmt, getBin, getJSON } from './data';
import { getLang, t, onLang } from './i18n';

type Mode = 'reference' | 'geometric' | 'fem' | 'diff';
type Scalar = 'disp' | 'stretch';

function viridis(x: number): [number, number, number] {
  const c = [[0.267, 0.005, 0.329], [0.229, 0.322, 0.546], [0.128, 0.567, 0.551], [0.369, 0.789, 0.383], [0.993, 0.906, 0.144]];
  x = Math.min(1, Math.max(0, x)) * 4; const i = Math.min(3, Math.floor(x)), f = x - i;
  return [0, 1, 2].map((k) => c[i][k] + (c[i + 1][k] - c[i][k]) * f) as [number, number, number];
}
function diverging(x: number): [number, number, number] {   // x in [-1, 1]: blue – white – red
  x = Math.max(-1, Math.min(1, x));
  return x < 0 ? [1 + x * 0.8, 1 + x * 0.55, 1] : [1, 1 - x * 0.6, 1 - x * 0.8];
}

export class Lab {
  lab: any; surf: any; disp: any = null; viewer!: Viewer; mesh!: THREE.Mesh; patella: THREE.Object3D | null = null; attach: THREE.Points | null = null;
  geo: Float32Array[] = []; fem: Float32Array[] = []; A0!: Float32Array;
  mode: Mode = 'geometric'; scalar: Scalar = 'disp'; kneeIdx = 4; actIdx = 0; showAttach = true;
  private side = el('aside', { class: 'tw-side lab-side' }); private legend = el('div', { class: 'cbar' }); private info = el('div', { class: 'tw-panel' });

  constructor(readonly root: HTMLElement) {}

  async load() {
    this.lab = await getJSON('deformation/deform_lab.json');
    this.disp = await getJSON<any>('deformation/failure_dispositions.json').catch(() => null);   // V4 investigation outcomes
    this.surf = await getJSON('deformation/vl_surface.json');
    const box = el('div', { class: 'tw-canvas lab-canvas', id: 'lab-canvas' });
    this.root.append(el('div', { class: 'tw-grid' }, el('div', { class: 'tw-viewport lab-vp' }, box, this.legend), this.side));
    this.viewer = new Viewer(box, { maxDpr: 1.5, background: '--viewport-bg' });
    await this.buildScene();
    const per = this.surf.V0_femur_frame.length * 3; const V0 = this.surf.V0_femur_frame;
    if (this.lab.fem?.available) { const b = new Float32Array(await getBin(this.lab.fem.bin)); for (let i = 0; i < this.lab.fem.states.length; i++) this.fem.push(b.subarray(i * per, (i + 1) * per)); }
    const g = new Int16Array(await getBin(this.lab.geometric.bin));
    for (let i = 0; i < this.lab.geometric.knee_deg.length; i++) {
      const f = new Float32Array(per); const q = g.subarray(i * per, (i + 1) * per);
      for (let v = 0; v < V0.length; v++) for (let k = 0; k < 3; k++) f[3 * v + k] = V0[v][k] + q[3 * v + k] * this.lab.geometric.scale;
      this.geo.push(f);
    }
    const flat = new Float32Array(per); V0.forEach((v: number[], i: number) => flat.set(v, 3 * i)); this.A0 = this.vertexAreas(flat);
    this.renderSide(); this.update();
    onLang(() => { this.renderSide(); this.update(); });
  }

  private async buildScene() {
    const s = this.surf; const g = new THREE.BufferGeometry(); const pos = new Float32Array(s.V0_femur_frame.length * 3);
    s.V0_femur_frame.forEach((v: number[], i: number) => pos.set(v, 3 * i));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(s.F.flat());
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3)); g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); this.viewer.root.add(this.mesh);
    const bones = await this.viewer.loadGLB(DATA + this.lab.bones_glb);
    bones.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, transparent: true, opacity: 0.5, depthWrite: false }); });
    this.patella = bones.getObjectByName('patella') ?? null;
    if (this.patella) { this.patella.updateMatrix(); this.patella.matrixAutoUpdate = false; this.patella.userData.base = this.patella.matrix.clone(); }
    this.viewer.root.add(bones);
    const idx = [...s.prox, ...s.dist]; const pp = new Float32Array(idx.length * 3), cc = new Float32Array(idx.length * 3);
    idx.forEach((v: number, i: number) => { pp.set(s.V0_femur_frame[v], 3 * i); cc.set(i < s.prox.length ? [0.15, 0.35, 0.9] : [0.95, 0.55, 0.1], 3 * i); });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    this.attach = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.006, vertexColors: true })); this.viewer.root.add(this.attach);
    this.viewer.frame(this.mesh, new THREE.Vector3(1, 0.2, 0.6));
  }

  /** per-vertex mean of incident triangle areas (used for the surface-area-stretch display) */
  private vertexAreas(P: ArrayLike<number>): Float32Array {
    const F = this.surf.F as number[][]; const n = P.length / 3; const A = new Float32Array(n); const cnt = new Float32Array(n);
    for (const [a, b, c] of F) {
      const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
      const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
      const ar = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      for (const k of [a, b, c]) { A[k] += ar; cnt[k]++; }
    }
    for (let i = 0; i < n; i++) A[i] /= Math.max(cnt[i], 1);
    return A;
  }

  private kneeValues(): number[] {
    if (this.mode === 'geometric') return this.lab.geometric.knee_deg;
    if (this.mode === 'fem') return [...new Set<number>(this.lab.fem.states.map((s: any) => s.knee_deg))].sort((a, b) => a - b);
    if (this.mode === 'diff') return this.lab.comparison.map((c: any) => c.knee_deg);
    return [0];
  }
  private actValues(knee: number): number[] {
    if (this.mode !== 'fem') return [0];
    return [...new Set<number>(this.lab.fem.states.filter((s: any) => s.knee_deg === knee).map((s: any) => s.activation))].sort((a, b) => a - b);
  }

  renderSide() {
    const femOK = !!this.lab.fem?.available;
    const tabs = el('div', { class: 'tw-tabs', role: 'tablist' }, ...([['reference', 'lab.mode.ref', true], ['geometric', 'lab.mode.geo', true], ['fem', 'lab.mode.fem', femOK], ['diff', 'lab.mode.diff', femOK && this.lab.comparison?.length]] as [Mode, string, boolean][]).map(([m, k, ok]) =>
      el('button', { role: 'tab', class: this.mode === m ? 'active' : '', disabled: !ok, onclick: () => { this.mode = m; this.kneeIdx = Math.min(this.kneeIdx, this.kneeValues().length - 1); this.actIdx = 0; this.renderSide(); this.update(); } }, t(k))));
    const kv = this.kneeValues(); this.kneeIdx = Math.min(this.kneeIdx, kv.length - 1);
    const av = this.actValues(kv[this.kneeIdx]); this.actIdx = Math.min(this.actIdx, av.length - 1);
    const knee = el('input', { type: 'range', min: '0', max: String(kv.length - 1), value: String(this.kneeIdx), 'aria-label': t('lab.knee'), oninput: (e: Event) => { this.kneeIdx = +(e.target as HTMLInputElement).value; this.actIdx = 0; this.renderSide(); this.update(); } });
    const act = el('input', { type: 'range', min: '0', max: String(Math.max(0, av.length - 1)), value: String(this.actIdx), disabled: av.length <= 1, 'aria-label': t('lab.act'), oninput: (e: Event) => { this.actIdx = +(e.target as HTMLInputElement).value; this.update(); this.renderSideLabels(); } });
    const sc = el('select', { 'aria-label': t('lab.scalar'), onchange: (e: Event) => { this.scalar = (e.target as HTMLSelectElement).value as Scalar; this.update(); } },
      el('option', { value: 'disp', selected: this.scalar === 'disp' }, t('lab.sc.disp')), el('option', { value: 'stretch', selected: this.scalar === 'stretch' }, t('lab.sc.stretch')));
    const att = el('label', { class: 'chk small' }, el('input', { type: 'checkbox', checked: this.showAttach, onchange: (e: Event) => { this.showAttach = (e.target as HTMLInputElement).checked; if (this.attach) this.attach.visible = this.showAttach; this.viewer.invalidate(); } }), ' ' + t('lab.attach'));
    this.ui = { kl: el('span', { class: 'small' }), al: el('span', { class: 'small' }) };
    // V4: each historical failed run links to its investigation (scope, outcome, follow-up); original IDs stay visible
    const ids: string[] = (this.lab.fem.failed_runs ?? []).map((f: string) => f.split(' ')[0]);
    const L = getLang() === 'zh' ? 'zh' : 'en';
    const failed = ids.length ? el('div', { class: 'small lab-fail' }, el('p', { class: 'muted' }, t('lab.failed.h')), el('ul', {}, ...ids.map((id) => {
      const d = this.disp?.runs?.[id];
      return el('li', {}, el('code', {}, id), d ? ` — ${d.scope[L]}. ${t('lab.failed.out')} ${d.outcome[L]} ${t('lab.failed.next')} ${d.next[L]} ` : ' ', el('a', { href: `../logs/#${d?.log ?? 'E12'}` }, d?.log ?? 'E12'));
    }))) : '';
    this.side.replaceChildren(tabs, el('label', {}, t('lab.knee'), knee, this.ui.kl), el('label', {}, t('lab.act'), act, this.ui.al), el('label', {}, t('lab.scalar'), sc), att, this.info,
      failed,
      this.mode !== 'geometric' ? el('p', { class: 'small warn' }, t('hm.lab.v1')) : '');
    this.renderSideLabels();
  }
  private ui: Record<string, HTMLElement> = {};
  private renderSideLabels() {
    const kv = this.kneeValues(); const knee = kv[this.kneeIdx] ?? 0; const av = this.actValues(knee);
    this.ui.kl.textContent = ' ' + t('lab.computed', { k: fmt(knee, 1) });
    this.ui.al.textContent = this.mode === 'fem' ? ` a = ${fmt(av[this.actIdx], 2)}` : this.mode === 'geometric' ? ' ' + t('lab.ignores') : ' —';
  }

  update() {
    const kv = this.kneeValues(); const knee = kv[this.kneeIdx] ?? 0; const av = this.actValues(knee); const a = av[this.actIdx] ?? 0;
    this.renderSideLabels();
    const V0 = this.surf.V0_femur_frame; let P: ArrayLike<number> | null = null; let rows: [string, string][] = []; let diff: number[] | null = null;
    if (this.mode === 'geometric') {
      const i = kv.indexOf(knee); P = this.geo[i]; const m = this.lab.geometric.metrics[i];
      rows = [[t('lab.model'), t('lab.model.a')], [t('lab.vol'), `${fmt(m.volume_rel_err * 100, 3)} %`], [t('lab.vol.lbs'), `${fmt(m.volume_rel_err_lbs_only * 100, 2)} %`],
        [t('lab.stretch'), fmt(m.stretch, 3)], [t('lab.maxd'), `${fmt(m.max_disp_mm, 1)} mm`], [t('lab.inside'), `${fmt(m.frac_vertices_inside_femur * 100, 2)} %`], [t('lab.runtime'), `${fmt(m.runtime_ms, 1)} ms`]];
    } else if (this.mode === 'fem') {
      const st = this.lab.fem.states.find((s: any) => s.knee_deg === knee && s.activation === a);
      if (st) { P = this.fem[st.index]; const m = st.metrics;
        rows = [[t('lab.model'), t('lab.model.b')], [t('lab.act'), fmt(a, 2)], [t('lab.vol'), `${fmt(m.volume_change_rel * 100, 3)} %`], [t('lab.force'), `${fmt(m.tendon_force_N, 1)} N`],
          [t('lab.maxd'), `${fmt(m.max_node_disp_mm, 1)} mm`], [t('lab.detf'), fmt(m.min_detF, 3)], [t('lab.static'), `${m.max_node_speed_mps.toExponential(1)} m/s`], [t('lab.run'), st.run]];
      } else rows = [[t('lab.knee'), t('lab.notcomputed')]];
    } else if (this.mode === 'diff') {
      const c = this.lab.comparison.find((x: any) => x.knee_deg === knee); diff = c.per_vertex_mm; P = this.geo[this.lab.geometric.knee_deg.indexOf(knee)];
      rows = [[t('lab.rms'), `${fmt(c.rms_mm, 1)} mm`], [t('lab.p95'), `${fmt(c.p95_mm, 1)} mm`], [t('lab.maxd'), `${fmt(c.max_mm, 1)} mm`], ['', t('lab.diff.meaning')]];
    } else rows = [[t('lab.geometry'), t('lab.geometry.v')]];
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute; const col = this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const cur = new Float32Array(V0.length * 3);
    for (let v = 0; v < V0.length; v++) for (let k = 0; k < 3; k++) cur[3 * v + k] = P ? P[3 * v + k] : V0[v][k];
    const A = this.scalar === 'stretch' && this.mode !== 'diff' ? this.vertexAreas(cur) : null;
    let maxd = 0; const cmax = 40;
    for (let v = 0; v < V0.length; v++) {
      pos.setXYZ(v, cur[3 * v], cur[3 * v + 1], cur[3 * v + 2]);
      let rgb: [number, number, number];
      if (this.mode === 'reference') rgb = [0.85, 0.33, 0.31];
      else if (diff) { maxd = Math.max(maxd, diff[v]); rgb = viridis(diff[v] / cmax); }
      else if (A) { const r = A[v] / this.A0[v]; maxd = Math.max(maxd, Math.abs(r - 1)); rgb = diverging((r - 1) / 0.25); }
      else { const d = Math.hypot(cur[3 * v] - V0[v][0], cur[3 * v + 1] - V0[v][1], cur[3 * v + 2] - V0[v][2]) * 1000; maxd = Math.max(maxd, d); rgb = viridis(d / cmax); }
      col.setXYZ(v, rgb[0], rgb[1], rgb[2]);
    }
    pos.needsUpdate = true; col.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
    if (this.patella) {
      const ki = this.lab.patella_in_femur.knee_deg.indexOf(knee); const T = ki >= 0 && this.mode !== 'reference' ? this.lab.patella_in_femur.delta[ki] : null;
      const M = T ? new THREE.Matrix4().set(T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8], T[9], T[10], T[11], 0, 0, 0, 1) : new THREE.Matrix4();
      this.patella.matrix.multiplyMatrices(M, this.patella.userData.base); this.patella.matrixWorldNeedsUpdate = true;
    }
    this.legend.innerHTML = this.mode === 'reference' ? '' : (A ? `<span>−25 %</span><span class="bar div"></span><span>+25 % · ${t('lab.sc.stretch')}</span>`
      : `<span>0 mm</span><span class="bar"></span><span>${cmax} mm · ${diff ? t('lab.rms').replace('RMS ', '') : t('lab.sc.disp')} (max ${maxd.toFixed(1)})</span>`);
    this.info.replaceChildren(el('table', { class: 'kv' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))));
    this.viewer.invalidate();
  }

  snapshot() { return { mode: this.mode, kneeIdx: this.kneeIdx, actIdx: this.actIdx, scalar: this.scalar }; }
}
