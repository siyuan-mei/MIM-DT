// Section B — interactive anatomy explorer (reference / predicted / hybrid anatomy).
import * as THREE from 'three';
import { Viewer } from './viewer';
import { DATA, el, fmt, getJSON } from './data';

export type Repr = 'reference' | 'predicted' | 'hybrid';
const TISSUES = ['bone', 'muscle', 'tendon', 'ligament', 'cartilage', 'meniscus'] as const;

export interface StructInfo {
  id: string; name: string; tissue: string; color: string; role: string; notes?: string; opensim?: string;
  volume_ml?: number; area_cm2?: number; dice?: number; hd95_mm?: number; assd_mm?: number; predicted_volume_ml?: number;
  to_published_stl_mean_mm?: number; in_reference_glb: boolean; in_predicted_glb: boolean; mapping?: string;
  provenance_reference: string; provenance_predicted: string;
}

export class AnatomyExplorer {
  viewer: Viewer;
  info: Record<string, StructInfo> = {};
  meta: any;
  groups: Record<'reference' | 'predicted', THREE.Group | null> = { reference: null, predicted: null };
  meshes: Record<string, { ref?: THREE.Mesh; pred?: THREE.Mesh }> = {};
  baseMatrix = new Map<THREE.Object3D, THREE.Matrix4>();
  repr: Repr = 'reference';
  tissueOn: Record<string, boolean> = { bone: true, muscle: true, tendon: true, ligament: true, cartilage: false, meniscus: false };
  hidden = new Set<string>();
  isolated: string | null = null;
  muscleOpacity = 1; boneOpacity = 1;
  selected: string | null = null;
  softTissueInMotion = false;
  private panel!: HTMLElement; private list!: HTMLElement; private status!: HTMLElement;

  constructor(readonly root: HTMLElement) {
    const canvasBox = el('div', { class: 'viewer', id: 'anatomy-canvas' });
    this.panel = el('div', { class: 'info-panel' }, el('p', { class: 'muted' }, 'Click a structure to inspect it.'));
    this.status = el('div', { class: 'status-line' }, 'Loading reconstructed anatomy…');
    const controls = this.buildControls();
    this.list = el('div', { class: 'struct-list' });
    root.append(el('div', { class: 'explorer' }, el('div', { class: 'explorer-main' }, canvasBox, this.status), el('aside', { class: 'explorer-side' }, controls, this.panel, this.list)));
    this.viewer = new Viewer(canvasBox);
    this.viewer.onPick = (m) => this.select(m ? (m.userData.sid as string) : null);
  }

  async load() {
    this.meta = await getJSON('anatomy/anatomy.json');
    for (const s of this.meta.structures as StructInfo[]) this.info[s.id] = s;
    const ref = await this.viewer.loadGLB(DATA + this.meta.glb.reference);
    this.prepare(ref, 'ref');
    this.groups.reference = ref; this.viewer.root.add(ref);
    this.viewer.frame(ref);
    this.renderList(); this.apply();
    this.status.textContent = `Reference anatomy: ${this.meta.triangles.reference.toLocaleString()} triangles (web copy; max mean deviation from the scientific mesh ` +
      `${Math.max(...this.meta.web_mesh_stats.reference.map((r: any) => r.web_vs_full_mean_mm)).toFixed(2)} mm).`;
  }

  private async ensurePredicted() {
    if (this.groups.predicted) return;
    this.status.textContent = 'Loading predicted (MuscleMap) anatomy…';
    const g = await this.viewer.loadGLB(DATA + this.meta.glb.predicted);
    this.prepare(g, 'pred'); this.groups.predicted = g; this.viewer.root.add(g);
    this.status.textContent = `Predicted anatomy loaded (${this.meta.triangles.predicted.toLocaleString()} triangles).`;
  }

  private prepare(g: THREE.Object3D, kind: 'ref' | 'pred') {
    // Flatten the glTF hierarchy: every mesh becomes a direct child of g carrying its full MRI-pose matrix,
    // so that per-structure (per-body) motion transforms can be applied independently.
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
      let id = '';
      for (let o: THREE.Object3D | null = m; o && o !== g; o = o.parent) { const n = o.name.replace(/_\d+$/, ''); if (this.info[n]) { id = n; break; } }
      const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      g.add(m); m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorldNeedsUpdate = true;
      const s = this.info[id];
      m.userData.sid = id; m.userData.kind = kind;
      const color = new THREE.Color(s?.color ?? '#999999');
      if (kind === 'pred') color.offsetHSL(0, -0.15, 0.08);
      m.material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.0, transparent: false, side: THREE.FrontSide });
      m.geometry.computeVertexNormals();
      if (id) (this.meshes[id] ??= {})[kind] = m;
      this.baseMatrix.set(m, M.clone());
    }
    for (const c of [...g.children]) if (!(c as THREE.Mesh).isMesh) g.remove(c);
  }

  private buildControls(): HTMLElement {
    const box = el('div', { class: 'controls' });
    const sel = el('select', { 'aria-label': 'Anatomy representation' },
      el('option', { value: 'reference' }, 'Reference anatomy (published labels → MIM-DT meshes)'),
      el('option', { value: 'predicted' }, 'Predicted anatomy (MuscleMap v1.4, fully automatic)'),
      el('option', { value: 'hybrid' }, 'Hybrid demo anatomy (predicted where available)')) as HTMLSelectElement;
    sel.onchange = async () => { this.repr = sel.value as Repr; if (this.repr !== 'reference') await this.ensurePredicted(); this.apply(); this.renderList(); };
    box.append(el('label', {}, 'Representation ', sel));
    const tbox = el('div', { class: 'toggles' });
    for (const t of TISSUES) {
      const cb = el('input', { type: 'checkbox' }) as HTMLInputElement; cb.checked = this.tissueOn[t];
      cb.onchange = () => { this.tissueOn[t] = cb.checked; this.apply(); };
      tbox.append(el('label', { class: `tissue tissue-${t}` }, cb, ' ' + t));
    }
    box.append(tbox);
    const mo = el('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: '1', 'aria-label': 'Muscle opacity' }) as HTMLInputElement;
    mo.oninput = () => { this.muscleOpacity = +mo.value; this.apply(); };
    const bo = el('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: '1', 'aria-label': 'Bone opacity' }) as HTMLInputElement;
    bo.oninput = () => { this.boneOpacity = +bo.value; this.apply(); };
    box.append(el('label', {}, 'Soft-tissue opacity ', mo), el('label', {}, 'Bone opacity ', bo));
    const reset = el('button', { onclick: () => { this.isolated = null; this.hidden.clear(); this.viewer.resetCamera(); this.apply(); this.renderList(); } }, 'Reset view');
    const q = el('select', { 'aria-label': 'Rendering quality' }, el('option', { value: '1.5' }, 'Standard quality'), el('option', { value: '1' }, 'Low quality (integrated GPU)')) as HTMLSelectElement;
    q.onchange = () => this.viewer.setMaxDpr(+q.value);
    box.append(el('div', { class: 'row' }, reset, q));
    return box;
  }

  visibleIds(): string[] {
    return Object.keys(this.meshes).filter((id) => this.isShown(id));
  }

  private isShown(id: string) {
    const s = this.info[id];
    if (!s) return false;
    if (this.isolated) return id === this.isolated;
    return this.tissueOn[s.tissue] !== false && !this.hidden.has(id);
  }

  apply() {
    for (const [id, m] of Object.entries(this.meshes)) {
      const s = this.info[id]; const show = this.isShown(id);
      const usePred = this.repr === 'predicted' || (this.repr === 'hybrid' && !!m.pred);
      const op = s?.tissue === 'bone' ? this.boneOpacity : this.muscleOpacity;
      for (const [kind, mesh] of [['ref', m.ref], ['pred', m.pred]] as const) {
        if (!mesh) continue;
        const on = show && (kind === 'pred' ? usePred : !usePred) && !(this.repr === 'predicted' && kind === 'ref');
        mesh.visible = on;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.opacity = op; mat.transparent = op < 0.999; mat.depthWrite = op >= 0.999;
        mat.emissive.set(id === this.selected ? 0x553311 : 0x000000);
      }
    }
    this.viewer.invalidate();
  }

  select(id: string | null) {
    this.selected = id; this.apply();
    const s = id ? this.info[id] : null;
    if (!s || !id) { this.panel.replaceChildren(el('p', { class: 'muted' }, 'Click a structure to inspect it.')); return; }
    const sid: string = id;
    const usePred = this.repr === 'predicted' || (this.repr === 'hybrid' && !!this.meshes[id]?.pred);
    const rows: [string, string][] = [
      ['Tissue', s.tissue], ['Geometry source', usePred ? s.provenance_predicted : s.provenance_reference],
      ['Volume (reference mesh)', s.volume_ml !== undefined ? `${fmt(s.volume_ml, 1)} mL` : '—'],
      ['Surface area', s.area_cm2 !== undefined ? `${fmt(s.area_cm2, 1)} cm²` : '—'],
      ['Predicted volume', s.predicted_volume_ml !== undefined ? `${fmt(s.predicted_volume_ml, 1)} mL` : 'not predicted'],
      ['Dice (MuscleMap vs reference)', s.dice !== undefined ? fmt(s.dice, 3) : 'not evaluable'],
      ['HD95 / ASSD', s.hd95_mm !== undefined ? `${fmt(s.hd95_mm, 1)} / ${fmt(s.assd_mm, 1)} mm` : '—'],
      ['Distance to published STL', s.to_published_stl_mean_mm !== undefined ? `${fmt(s.to_published_stl_mean_mm, 2)} mm (mean)` : '—'],
      ['MuscleMap mapping', s.mapping || '—'], ['OpenSim', s.opensim || '—'],
    ];
    this.panel.replaceChildren(el('h4', {}, s.name), el('table', { class: 'kv' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))),
      s.notes ? el('p', { class: 'note' }, s.notes) : '',
      el('div', { class: 'row' }, el('button', { onclick: () => { this.isolated = this.isolated === sid ? null : sid; this.apply(); } }, this.isolated === sid ? 'Show all' : 'Isolate'),
        el('button', { onclick: () => { this.hidden.add(sid); this.select(null); this.renderList(); } }, 'Hide')));
  }

  renderList() {
    const q = el('input', { type: 'search', placeholder: 'Filter structures…', 'aria-label': 'Filter structures' }) as HTMLInputElement;
    const ul = el('ul');
    const draw = () => {
      ul.replaceChildren();
      const items = (this.meta.structures as StructInfo[]).filter((s) => this.meshes[s.id] && s.name.toLowerCase().includes(q.value.toLowerCase()));
      for (const s of items) {
        const cb = el('input', { type: 'checkbox' }) as HTMLInputElement; cb.checked = !this.hidden.has(s.id);
        cb.onchange = () => { cb.checked ? this.hidden.delete(s.id) : this.hidden.add(s.id); this.apply(); };
        const pred = this.meshes[s.id]?.pred ? ' ●' : '';
        ul.append(el('li', {}, cb, el('span', { class: 'swatch', style: `background:${s.color}` }),
          el('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); this.select(s.id); } }, s.name + pred)));
      }
    };
    q.oninput = draw; draw();
    this.list.replaceChildren(el('h4', {}, 'Structures ', el('span', { class: 'muted' }, '(● = automatic prediction available)')), q, ul);
  }

  /** Motion support: apply per-body delta transforms (ground→ground) to bone nodes; hide soft tissue. */
  setNodeDelta(bodyOfNode: (id: string) => string | null, deltas: Record<string, THREE.Matrix4> | null) {
    for (const [node, base] of this.baseMatrix) {
      const id = node.userData.sid as string;
      const body = id ? bodyOfNode(id) : null;
      if (deltas && body && deltas[body]) node.matrix.multiplyMatrices(deltas[body], base);
      else node.matrix.copy(base);
      node.matrixWorldNeedsUpdate = true;
    }
    this.viewer.invalidate();
  }
}
