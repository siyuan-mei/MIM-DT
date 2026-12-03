// Section E — muscle deformation laboratory (precomputed states only; no live FEM, no invented bulging).
import * as THREE from 'three';
import { Viewer } from './viewer';
import { DATA, el, fmt, getBin, getJSON } from './data';

type Mode = 'reference' | 'geometric' | 'fem' | 'diff';

function viridis(t: number): [number, number, number] {
  const c = [[0.267, 0.005, 0.329], [0.229, 0.322, 0.546], [0.128, 0.567, 0.551], [0.369, 0.789, 0.383], [0.993, 0.906, 0.144]];
  t = Math.min(1, Math.max(0, t)) * 4; const i = Math.min(3, Math.floor(t)), f = t - i;
  return [0, 1, 2].map((k) => c[i][k] + (c[i + 1][k] - c[i][k]) * f) as [number, number, number];
}

export class DeformLab {
  lab: any; surf: any; viewer!: Viewer; mesh!: THREE.Mesh; patella: THREE.Object3D | null = null;
  geo: Float32Array[] = []; fem: Float32Array[] = [];
  mode: Mode = 'geometric'; knee = 0; act = 0; colorMax = 40;
  private info = el('div', { class: 'info-panel' }); private legend = el('div', { class: 'cbar' });
  private kneeSl = el('input', { type: 'range', min: '0', max: '0', step: '1', value: '0', 'aria-label': 'Knee flexion state' }) as HTMLInputElement;
  private actSl = el('input', { type: 'range', min: '0', max: '0', step: '1', value: '0', 'aria-label': 'Activation state' }) as HTMLInputElement;
  private kneeLab = el('span'); private actLab = el('span'); private attach: THREE.Points | null = null;

  constructor(readonly root: HTMLElement) {}

  async load() {
    this.lab = await getJSON('deformation/deform_lab.json');
    this.surf = await getJSON('deformation/vl_surface.json');
    const box = el('div', { class: 'viewer small', id: 'lab-canvas' });
    const modes = el('div', { class: 'seg-tabs', role: 'tablist' });
    const mk = (m: Mode, label: string, enabled = true) => {
      const b = el('button', { role: 'tab', class: m === this.mode ? 'active' : '', disabled: !enabled, title: enabled ? '' : this.lab.fem.reason ?? '',
        onclick: () => { this.mode = m; modes.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); this.syncSliders(); this.update(); } }, label);
      modes.append(b);
    };
    const femOK = !!this.lab.fem?.available;
    mk('reference', 'Reference (MRI)'); mk('geometric', 'Model A: geometric'); mk('fem', 'Model B: FEM (ArtiSynth)', femOK); mk('diff', '|A − B| difference', femOK && this.lab.comparison?.length > 0);
    this.kneeSl.oninput = () => this.update(); this.actSl.oninput = () => this.update();
    const att = el('input', { type: 'checkbox', checked: true }) as HTMLInputElement; att.onchange = () => { if (this.attach) this.attach.visible = att.checked; this.viewer.invalidate(); };
    this.root.append(el('div', { class: 'explorer' }, el('div', { class: 'explorer-main' }, box, this.legend),
      el('aside', { class: 'explorer-side' }, modes, el('label', {}, 'Knee flexion ', this.kneeSl, this.kneeLab), el('label', {}, 'Activation ', this.actSl, this.actLab),
        el('label', { class: 'small' }, att, ' show attachment / boundary regions (blue: femoral, orange: tendon/patella)'), this.info)));
    this.viewer = new Viewer(box, { maxDpr: 1.5, background: 0xf7f5f1 });
    await this.buildScene();
    if (femOK) {
      const buf = new Float32Array(await getBin(this.lab.fem.bin)); const per = this.surf.V0_femur_frame.length * 3;
      for (let i = 0; i < this.lab.fem.states.length; i++) this.fem.push(buf.subarray(i * per, (i + 1) * per));
    }
    const g = new Int16Array(await getBin(this.lab.geometric.bin)); const per = this.surf.V0_femur_frame.length * 3;
    for (let i = 0; i < this.lab.geometric.knee_deg.length; i++) {
      const f = new Float32Array(per); const q = g.subarray(i * per, (i + 1) * per); const V0 = this.surf.V0_femur_frame;
      for (let v = 0; v < V0.length; v++) for (let k = 0; k < 3; k++) f[3 * v + k] = V0[v][k] + q[3 * v + k] * this.lab.geometric.scale;
      this.geo.push(f);
    }
    this.syncSliders(); this.update();
  }

  private async buildScene() {
    const s = this.surf; const g = new THREE.BufferGeometry();
    const pos = new Float32Array(s.V0_femur_frame.length * 3); s.V0_femur_frame.forEach((v: number[], i: number) => pos.set(v, 3 * i));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(s.F.flat());
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
    g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    this.viewer.root.add(this.mesh);
    const bones = await this.viewer.loadGLB(DATA + this.lab.bones_glb);
    bones.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, transparent: true, opacity: 0.55, depthWrite: false }); });
    this.patella = bones.getObjectByName('patella') ?? null;
    if (this.patella) { this.patella.updateMatrix(); this.patella.matrixAutoUpdate = false; this.patella.userData.base = this.patella.matrix.clone(); }
    this.viewer.root.add(bones);
    const pts = new THREE.BufferGeometry(); const idx = [...s.prox, ...s.dist];
    const pp = new Float32Array(idx.length * 3), cc = new Float32Array(idx.length * 3);
    idx.forEach((v: number, i: number) => { pp.set(s.V0_femur_frame[v], 3 * i); cc.set(i < s.prox.length ? [0.15, 0.35, 0.9] : [0.95, 0.55, 0.1], 3 * i); });
    pts.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pts.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    this.attach = new THREE.Points(pts, new THREE.PointsMaterial({ size: 0.006, vertexColors: true }));
    this.viewer.root.add(this.attach);
    this.viewer.frame(this.mesh, new THREE.Vector3(1, 0.2, 0.6));
  }

  /** Knee/activation sliders snap to states that were actually computed for the current mode. */
  private kneeValues(): number[] {
    if (this.mode === 'geometric') return this.lab.geometric.knee_deg;
    if (this.mode === 'fem') return [...new Set<number>(this.lab.fem.states.map((s: any) => s.knee_deg))].sort((a, b) => a - b);
    if (this.mode === 'diff') return this.lab.comparison.map((c: any) => c.knee_deg);
    return [0];
  }
  private actValues(): number[] {
    if (this.mode !== 'fem') return [0];
    const k = this.kneeValues()[+this.kneeSl.value] ?? 0;
    return [...new Set<number>(this.lab.fem.states.filter((s: any) => s.knee_deg === k).map((s: any) => s.activation))].sort((a, b) => a - b);
  }
  private syncSliders() {
    const kv = this.kneeValues(); this.kneeSl.max = String(kv.length - 1); this.kneeSl.value = String(Math.min(+this.kneeSl.value, kv.length - 1));
    const av = this.actValues(); this.actSl.max = String(Math.max(0, av.length - 1)); this.actSl.value = String(Math.min(+this.actSl.value, av.length - 1));
    this.actSl.disabled = av.length <= 1;
  }

  update() {
    this.syncSliders();
    const kv = this.kneeValues(), av = this.actValues();
    const knee = kv[+this.kneeSl.value] ?? 0, act = av[+this.actSl.value] ?? 0;
    this.kneeLab.textContent = ` ${fmt(knee, 1)}° (computed state)`;
    this.actLab.textContent = this.mode === 'fem' ? ` a = ${fmt(act, 2)}` : this.mode === 'geometric' ? ' (Model A ignores activation)' : ' —';
    const V0 = this.surf.V0_femur_frame; let P: ArrayLike<number> | null = null; let rows: [string, string][] = []; let scalar: number[] | null = null;
    if (this.mode === 'geometric') {
      const i = kv.indexOf(knee); P = this.geo[i]; const m = this.lab.geometric.metrics[i];
      rows = [['Model', 'A — attachment-aware LBS + volume constraint'], ['Volume change', `${fmt(m.volume_rel_err * 100, 3)} %`],
        ['Volume change without correction', `${fmt(m.volume_rel_err_lbs_only * 100, 2)} %`], ['Line-of-action stretch', fmt(m.stretch, 3)],
        ['Max displacement', `${fmt(m.max_disp_mm, 1)} mm`], ['Vertices inside femur', `${fmt(m.frac_vertices_inside_femur * 100, 2)} %`], ['Runtime', `${fmt(m.runtime_ms, 1)} ms / state`]];
    } else if (this.mode === 'fem') {
      const st = this.lab.fem.states.find((s: any) => s.knee_deg === knee && s.activation === act);
      if (st) { P = this.fem[st.index]; const m = st.metrics;
        rows = [['Model', 'B — ArtiSynth FEM (Mooney-Rivlin + Blemker muscle)'], ['Activation input', fmt(act, 2)], ['Volume change', `${fmt(m.volume_change_rel * 100, 3)} %`],
          ['Tendon (spring) force', `${fmt(m.tendon_force_N, 1)} N`], ['Max nodal displacement', `${fmt(m.max_node_disp_mm, 1)} mm`],
          ['min det F', fmt(m.min_detF, 3)], ['Quasi-static check (max node speed)', `${m.max_node_speed_mps.toExponential(1)} m/s`], ['Run', st.run]]; }
      else rows = [['State', 'not computed (no extrapolation)']];
    } else if (this.mode === 'diff') {
      const c = this.lab.comparison.find((x: any) => x.knee_deg === knee); scalar = c.per_vertex_mm;
      const gi = this.lab.geometric.knee_deg.indexOf(knee); P = this.geo[gi];
      rows = [['Comparison', `passive, knee ${knee}°`], ['RMS |A−B|', `${fmt(c.rms_mm, 1)} mm`], ['95th percentile', `${fmt(c.p95_mm, 1)} mm`], ['Max', `${fmt(c.max_mm, 1)} mm`],
        ['Meaning', 'model disagreement, NOT error vs. in-vivo truth (no dynamic ground truth)']];
    } else { rows = [['Geometry', 'MRI-derived VL simulation surface (1,502 vertices)'], ['Provenance', 'published reference labels → MIM-DT reconstruction']]; }
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute; const col = this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    let maxd = 0;
    for (let v = 0; v < V0.length; v++) {
      const x = P ? P[3 * v] : V0[v][0], y = P ? P[3 * v + 1] : V0[v][1], z = P ? P[3 * v + 2] : V0[v][2];
      pos.setXYZ(v, x, y, z);
      const d = scalar ? scalar[v] : Math.hypot(x - V0[v][0], y - V0[v][1], z - V0[v][2]) * 1000; maxd = Math.max(maxd, d);
      const [r, g, b] = this.mode === 'reference' ? [0.85, 0.33, 0.31] : viridis(d / this.colorMax); col.setXYZ(v, r, g, b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
    if (this.patella) {
      const ki = this.lab.patella_in_femur.knee_deg.indexOf(knee);
      const T = ki >= 0 ? this.lab.patella_in_femur.delta[ki] : null;
      const M = T ? new THREE.Matrix4().set(T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8], T[9], T[10], T[11], 0, 0, 0, 1) : new THREE.Matrix4();
      this.patella.matrix.multiplyMatrices(M, this.patella.userData.base); this.patella.matrixWorldNeedsUpdate = true;
    }
    this.legend.innerHTML = this.mode === 'reference' ? '' : `<span>0 mm</span><span class="bar"></span><span>${this.colorMax} mm ${this.mode === 'diff' ? '|A−B|' : 'displacement from MRI pose'} (max ${maxd.toFixed(1)} mm)</span>`;
    this.info.replaceChildren(el('table', { class: 'kv' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))));
    this.viewer.invalidate();
  }
}
