// Section "Interactive digital twin": one viewport, one clock, synchronized signals where synchronization is real.
import * as THREE from 'three';
import { Viewer, isVisibleChain } from './viewer';
import { LineChart, Series } from './charts';
import { DATA, el, fmt, getBin, getJSON } from './data';
import { t, anatName, onLang } from './i18n';
import { MriInspector } from './mri';

export interface StructInfo {
  id: string; name: string; tissue: string; color: string; role: string; notes?: string; opensim?: string; mapping?: string;
  volume_ml?: number; area_cm2?: number; dice?: number; hd95_mm?: number; assd_mm?: number; predicted_volume_ml?: number;
  to_published_stl_mean_mm?: number; watertight?: boolean; components?: number; in_reference_glb: boolean; in_predicted_glb: boolean;
}
interface Motion {
  id: string; time: number[]; q: Record<string, number[]>; deltas: Record<string, number[][]>; body_of_structure: Record<string, string>;
  vl: { bin: string; scale: number; n_frames: number; frame_step: number }; emg: string | null;
  muscles: Record<string, { mtu_length_mm: number[]; knee_moment_arm_mm: number[]; hip_flexion_moment_arm_mm: number[] }>;
}
type Seq = 'static' | 'opencap_squats' | 'uci_seated_extension';
type Repr = 'reference' | 'predicted' | 'hybrid';

const TISSUES = ['bone', 'muscle', 'tendon', 'ligament', 'cartilage', 'meniscus'];
const EMG_OF: Record<string, { ch: string; proxy: boolean }> = {
  vastus_lateralis: { ch: 'VM', proxy: true }, vastus_medialis: { ch: 'VM', proxy: false }, rectus_femoris: { ch: 'RF', proxy: false },
  biceps_femoris_lh: { ch: 'BF', proxy: false }, semitendinosus: { ch: 'ST', proxy: false },
};
const LABELLED = ['femur', 'tibia', 'patella', 'pelvis', 'vastus_lateralis', 'rectus_femoris', 'vastus_medialis', 'gastrocnemius_medial', 'biceps_femoris_lh', 'tibialis_anterior', 'quadriceps_tendon', 'gluteus_maximus'];
const m4 = (a: number[]) => new THREE.Matrix4().set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1);

export class Twin {
  viewer!: Viewer; meta: any; info: Record<string, StructInfo> = {};
  meshes: Record<string, { ref?: THREE.Mesh; pred?: THREE.Mesh }> = {}; base = new Map<THREE.Mesh, THREE.Matrix4>();
  repr: Repr = 'reference'; tissueOn: Record<string, boolean> = { bone: true, muscle: true, tendon: true, ligament: true, cartilage: false, meniscus: false };
  hidden = new Set<string>(); isolated: string | null = null; selected: string | null = 'vastus_lateralis';
  softOp = 1; boneOp = 1; labelsOn = true; softInMotion = false;
  seq: Seq = 'static'; motions: Partial<Record<Seq, Motion>> = {}; emg: any = null; vlSurf: any; femRef = new THREE.Matrix4();
  vlFrames: Record<string, Int16Array[]> = {}; vlMesh: THREE.Mesh | null = null;
  time = 0; playing = false; speed = 1; private last = 0; charts: LineChart[] = []; tab: 'structures' | 'selected' | 'mri' = 'selected';
  private ui: Record<string, HTMLElement> = {}; private mri: MriInspector | null = null; private labelEls = new Map<string, HTMLElement>();
  private centroids = new Map<THREE.Mesh, THREE.Vector3>();

  constructor(readonly root: HTMLElement, readonly opts: { signalsRoot?: HTMLElement } = {}) {}
  ghostOn = false; private ghost: THREE.Mesh | null = null; stripCharts: LineChart[] = [];

  // ------------------------------------------------------------------ layout
  async load() {
    const vp = el('div', { class: 'tw-viewport' });
    const canvas = el('div', { class: 'tw-canvas', id: 'twin-canvas' });
    this.ui.chips = el('div', { class: 'tw-chips' }); this.ui.labels = el('div', { class: 'tw-labels' });
    this.ui.status = el('div', { class: 'tw-status' });
    this.ui.tools = el('div', { class: 'tw-tools' });
    vp.append(canvas, this.ui.labels, this.ui.chips, this.ui.tools, this.ui.status);
    this.ui.tabs = el('div', { class: 'tw-tabs', role: 'tablist' }); this.ui.panel = el('div', { class: 'tw-panel' });
    const side = el('aside', { class: 'tw-side' }, this.ui.tabs, this.ui.panel);
    this.ui.bar = el('div', { class: 'tw-bar' }); this.ui.notice = el('div', { class: 'tw-notice' });
    this.ui.chain = el('div', { class: 'tw-chain' }); this.ui.charts = el('div', { class: 'tw-charts' }); this.ui.strip = el('div', { class: 'tw-strip' });
    this.root.append(el('div', { class: 'tw-grid' }, vp, side), this.ui.bar, this.ui.strip, this.ui.notice);
    const lower = el('div', { class: 'tw-lower' }, this.ui.charts, this.ui.chain);
    (this.opts.signalsRoot ?? this.root).append(lower);
    this.ui.status.textContent = t('demo.loading');
    this.viewer = new Viewer(canvas);
    this.viewer.onPick = (m) => { if (m?.userData.sid) this.select(m.userData.sid); };
    this.viewer.onRender = () => this.placeLabels();
    this.meta = await getJSON('anatomy/anatomy.json');
    for (const s of this.meta.structures as StructInfo[]) this.info[s.id] = s;
    const g = await this.viewer.loadGLB(DATA + this.meta.glb.reference); this.prepare(g, 'ref'); this.viewer.root.add(g);
    this.viewer.frame(g, new THREE.Vector3(0.55, 0.12, 1));
    this.vlSurf = await getJSON('deformation/vl_surface.json');
    const f = this.vlSurf.femur_ref_pose; this.femRef = m4([...f[0], ...f[1], ...f[2]]);
    this.buildBar(); this.render(); this.apply();
    onLang(() => this.render());
  }

  private prepare(g: THREE.Object3D, kind: 'ref' | 'pred') {
    g.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = []; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
      let id = '';
      for (let o: THREE.Object3D | null = m; o && o !== g; o = o.parent) { const n = o.name.replace(/_\d+$/, ''); if (this.info[n]) { id = n; break; } }
      const M = m.matrixWorld.clone(); g.add(m); m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorldNeedsUpdate = true;
      m.userData.sid = id; m.userData.kind = kind;
      const c = new THREE.Color(this.info[id]?.color ?? '#999'); if (kind === 'pred') c.offsetHSL(0.55, -0.1, 0.05);
      m.material = new THREE.MeshStandardMaterial({ color: c, roughness: 0.62 });
      m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
      this.centroids.set(m, m.geometry.boundingSphere!.center.clone());
      if (id) (this.meshes[id] ??= {})[kind] = m;
      this.base.set(m, M.clone());
    }
    for (const c of [...g.children]) if (!(c as THREE.Mesh).isMesh) g.remove(c);
  }

  private async ensurePredicted() {
    if (Object.values(this.meshes).some((m) => m.pred)) return;
    const g = await this.viewer.loadGLB(DATA + this.meta.glb.predicted); this.prepare(g, 'pred'); this.viewer.root.add(g);
  }

  // ------------------------------------------------------------------ text (re-run on language change)
  render() {
    const errMax = Math.max(...this.meta.web_mesh_stats.reference.map((r: any) => r.web_vs_full_mean_mm));
    this.ui.status.textContent = t('demo.ready', { tri: this.meta.triangles.reference.toLocaleString(), err: errMax.toFixed(2) });
    this.renderTools(); this.renderTabs(); this.renderPanel(); this.renderBar(); this.renderNotice(); this.renderChips(); this.renderChain(); this.buildCharts();
    this.labelEls.forEach((e, id) => { e.textContent = anatName(id, this.info[id]?.name ?? id); });
  }

  private renderTools() {
    const lab = el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: this.labelsOn, onchange: (e: Event) => { this.labelsOn = (e.target as HTMLInputElement).checked; this.viewer.invalidate(); } }), ' ' + t('demo.labels'));
    const q = el('select', { 'aria-label': t('demo.quality'), onchange: (e: Event) => this.viewer.setMaxDpr(+(e.target as HTMLSelectElement).value) },
      el('option', { value: '1.5' }, t('demo.q.std')), el('option', { value: '1' }, t('demo.q.low'))) as HTMLSelectElement;
    q.value = String(this.viewer.maxDpr);
    const gh = el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: this.ghostOn, onchange: (e: Event) => { this.ghostOn = (e.target as HTMLInputElement).checked; this.applyFrame(); } }), ' ' + t('demo.ghost'));
    this.ui.tools.replaceChildren(lab, gh, el('button', { onclick: () => this.viewer.resetCamera() }, t('demo.reset')), q);
  }

  private renderTabs() {
    const mk = (k: typeof this.tab, label: string) => el('button', { role: 'tab', class: this.tab === k ? 'active' : '', 'aria-selected': String(this.tab === k), onclick: () => { this.tab = k; this.renderTabs(); this.renderPanel(); } }, label);
    this.ui.tabs.replaceChildren(mk('selected', t('demo.tab.selected')), mk('structures', t('demo.tab.structures')), mk('mri', t('demo.tab.mri')));
  }

  private renderPanel() {
    const p = this.ui.panel;
    if (this.tab === 'mri') {
      if (!this.mri) { const box = el('div', { class: 'tw-mri' }); this.mri = new MriInspector(box, () => this.info); this.ui.mriBox = box;
        this.mri.load().catch((e) => box.append(el('p', { class: 'warn' }, t('err.mri', { e: String(e) })))); }
      else this.mri.renderText();
      p.replaceChildren(this.ui.mriBox); return;
    }
    if (this.tab === 'structures') { p.replaceChildren(this.structuresPanel()); return; }
    p.replaceChildren(this.selectedPanel());
  }

  private structuresPanel() {
    const box = el('div', { class: 'tw-struct' });
    const repr = el('select', { 'aria-label': t('demo.repr') }, el('option', { value: 'reference' }, t('demo.repr.ref')), el('option', { value: 'predicted' }, t('demo.repr.pred')),
      el('option', { value: 'hybrid' }, t('demo.repr.hyb'))) as HTMLSelectElement;
    repr.value = this.repr;
    repr.onchange = async () => { this.repr = repr.value as Repr; if (this.repr !== 'reference') await this.ensurePredicted(); this.apply(); this.renderChips(); };
    const tog = el('div', { class: 'toggles' }, ...TISSUES.map((ts) => el('label', { class: `chk tissue-${ts}` },
      el('input', { type: 'checkbox', checked: this.tissueOn[ts], onchange: (e: Event) => { this.tissueOn[ts] = (e.target as HTMLInputElement).checked; this.apply(); } }), ' ' + t(`tissue.${ts}`))));
    const rng = (v: number, cb: (x: number) => void, aria: string) => el('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: String(v), 'aria-label': aria,
      oninput: (e: Event) => { cb(+(e.target as HTMLInputElement).value); this.apply(); } });
    const filter = el('input', { type: 'search', placeholder: t('demo.filter'), 'aria-label': t('demo.filter') }) as HTMLInputElement;
    const ul = el('ul', { class: 'slist' });
    const draw = () => {
      ul.replaceChildren(...(this.meta.structures as StructInfo[]).filter((s) => this.meshes[s.id] && anatName(s.id, s.name).toLowerCase().includes(filter.value.toLowerCase())).map((s) =>
        el('li', { class: s.id === this.selected ? 'sel' : '' },
          el('input', { type: 'checkbox', checked: !this.hidden.has(s.id), 'aria-label': anatName(s.id, s.name), onchange: (e: Event) => { (e.target as HTMLInputElement).checked ? this.hidden.delete(s.id) : this.hidden.add(s.id); this.apply(); } }),
          el('span', { class: 'sw', style: `background:${s.color}` }),
          el('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); this.select(s.id); } }, anatName(s.id, s.name) + (this.meshes[s.id]?.pred || s.in_predicted_glb ? ' ●' : '')))));
    };
    filter.oninput = draw; draw();
    box.append(el('label', {}, t('demo.repr'), repr), tog, el('label', {}, t('demo.opacity.soft'), rng(this.softOp, (x) => (this.softOp = x), t('demo.opacity.soft'))),
      el('label', {}, t('demo.opacity.bone'), rng(this.boneOp, (x) => (this.boneOp = x), t('demo.opacity.bone'))),
      el('label', { class: 'chk small' }, el('input', { type: 'checkbox', checked: this.softInMotion, onchange: (e: Event) => { this.softInMotion = (e.target as HTMLInputElement).checked; this.applyFrame(); } }), ' ' + t('demo.soft')),
      filter, el('p', { class: 'small muted' }, t('demo.predicted.mark')), ul);
    return box;
  }

  private selectedPanel() {
    const s = this.selected ? this.info[this.selected] : null;
    if (!s) return el('p', { class: 'muted' }, t('demo.pick'));
    const usePred = this.repr === 'predicted' || (this.repr === 'hybrid' && !!this.meshes[s.id]?.pred);
    const rows: [string, string][] = [
      [t('info.tissue'), t(`tissue.${s.tissue}`)], [t('info.source'), usePred ? t('info.src.pred') : t('info.src.ref')],
      [t('info.volume'), s.volume_ml !== undefined ? `${fmt(s.volume_ml, 1)} ${t('info.ml')}` : '—'],
      [t('info.area'), s.area_cm2 !== undefined ? `${fmt(s.area_cm2, 1)} ${t('info.cm2')}` : '—'],
      [t('info.predvol'), s.predicted_volume_ml !== undefined ? `${fmt(s.predicted_volume_ml, 1)} ${t('info.ml')}` : t('info.notpred')],
      [t('info.dice'), s.dice !== undefined ? fmt(s.dice, 3) : t('info.notevaluable')],
      [t('info.hd'), s.hd95_mm !== undefined ? `${fmt(s.hd95_mm, 1)} / ${fmt(s.assd_mm, 1)} ${t('info.mm')}` : '—'],
      [t('info.stl'), s.to_published_stl_mean_mm !== undefined ? `${fmt(s.to_published_stl_mean_mm, 2)} ${t('info.mm')}` : '—'],
      [t('info.watertight'), s.watertight ? t('info.watertight.yes', { c: s.components ?? 1 }) : '—'],
      [t('info.mapping'), s.mapping || '—'], [t('info.opensim'), s.opensim || '—']];
    const iso = el('button', { onclick: () => { this.isolated = this.isolated === s.id ? null : s.id; this.apply(); this.renderPanel(); } }, this.isolated === s.id ? t('demo.showall') : t('demo.isolate'));
    return el('div', { class: 'tw-sel' }, el('h3', {}, anatName(s.id, s.name)), s.id !== anatName(s.id, s.name) && anatName(s.id, s.name) !== s.name ? el('div', { class: 'muted small' }, s.name) : '',
      el('table', { class: 'kv' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))),
      s.notes ? el('p', { class: 'note' }, s.notes) : '', el('div', { class: 'row' }, iso));
  }

  // ------------------------------------------------------------------ visibility
  private isShown(id: string) {
    const s = this.info[id]; if (!s) return false;
    if (this.isolated) return id === this.isolated;
    return this.tissueOn[s.tissue] !== false && !this.hidden.has(id);
  }

  apply() {
    const moving = this.seq !== 'static';
    for (const [id, m] of Object.entries(this.meshes)) {
      const s = this.info[id]; const usePred = this.repr === 'predicted' || (this.repr === 'hybrid' && !!m.pred);
      const op = s?.tissue === 'bone' ? this.boneOp : this.softOp;
      for (const [kind, mesh] of [['ref', m.ref], ['pred', m.pred]] as const) {
        if (!mesh) continue;
        let on = this.isShown(id) && (kind === 'pred' ? usePred : !usePred);
        if (moving && s.tissue !== 'bone' && (!this.softInMotion || id === 'vastus_lateralis')) on = false;
        mesh.visible = on;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.opacity = op; mat.transparent = op < 0.999; mat.depthWrite = op >= 0.999;
        mat.emissive.set(id === this.selected ? 0x4a2a10 : 0x000000);
      }
    }
    if (this.vlMesh) { this.vlMesh.visible = moving && this.isShown('vastus_lateralis'); (this.vlMesh.material as THREE.MeshStandardMaterial).emissive.set(this.selected === 'vastus_lateralis' ? 0x4a2a10 : 0); }
    this.viewer.invalidate();
  }

  select(id: string) {
    this.selected = id; this.tab = this.tab === 'mri' ? 'mri' : 'selected';
    this.apply(); this.renderTabs(); this.renderPanel(); this.buildCharts(); this.renderChain();
  }

  // ------------------------------------------------------------------ labels
  private placeLabels() {
    const L = this.ui.labels; if (!L) return;
    const ids = this.labelsOn ? [...new Set([...LABELLED, ...(this.selected ? [this.selected] : [])])] : [];
    const w = L.clientWidth, h = L.clientHeight; const v = new THREE.Vector3();
    for (const [id, e] of this.labelEls) if (!ids.includes(id)) { e.remove(); this.labelEls.delete(id); }
    for (const id of ids) {
      const m = this.meshes[id]; const mesh = (m?.ref?.visible ? m.ref : m?.pred?.visible ? m.pred : null) ?? (id === 'vastus_lateralis' && this.vlMesh?.visible ? this.vlMesh : null);
      let e = this.labelEls.get(id);
      if (!mesh) { if (e) e.style.display = 'none'; continue; }
      if (!e) { e = el('div', { class: 'tw-label' }, anatName(id, this.info[id]?.name ?? id)); L.append(e); this.labelEls.set(id, e); }
      const c = mesh === this.vlMesh ? this.vlCentroid() : this.centroids.get(mesh)!;
      v.copy(c).applyMatrix4(mesh.matrixWorld).project(this.viewer.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      e.style.display = vis ? '' : 'none'; e.classList.toggle('sel', id === this.selected);
      e.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
  }
  private vlC = new THREE.Vector3();
  private vlCentroid() { if (this.vlMesh) { this.vlMesh.geometry.computeBoundingSphere(); this.vlC.copy(this.vlMesh.geometry.boundingSphere!.center); } return this.vlC; }

  // ------------------------------------------------------------------ motion
  private buildBar() {
    this.ui.seqSel = el('select', { 'aria-label': 'sequence' }) as HTMLSelectElement;
    (this.ui.seqSel as HTMLSelectElement).onchange = () => this.setSeq((this.ui.seqSel as HTMLSelectElement).value as Seq);
    this.ui.play = el('button', { class: 'primary', onclick: () => this.toggle() });
    this.ui.speed = el('select', { onchange: (e: Event) => (this.speed = +(e.target as HTMLSelectElement).value) }, ...[0.25, 0.5, 1, 2].map((v) => el('option', { value: String(v), selected: v === 1 }, `${v}×`)));
    this.ui.scrub = el('input', { type: 'range', min: '0', max: '1000', value: '0', class: 'scrub' });
    (this.ui.scrub as HTMLInputElement).oninput = () => { this.pause(); this.setTime((+(this.ui.scrub as HTMLInputElement).value / 1000) * this.duration()); };
    this.ui.readout = el('span', { class: 'readout' });
  }

  private renderBar() {
    const sel = this.ui.seqSel as HTMLSelectElement;
    sel.replaceChildren(el('option', { value: 'static' }, t('demo.seq.static')), el('option', { value: 'opencap_squats' }, 'OpenCap · squats'), el('option', { value: 'uci_seated_extension' }, 'UCI · seated knee extension'));
    sel.value = this.seq; sel.setAttribute('aria-label', t('demo.seq'));
    this.ui.play.textContent = this.playing ? t('demo.pause') : t('demo.play');
    (this.ui.play as HTMLButtonElement).disabled = this.seq === 'static'; (this.ui.scrub as HTMLInputElement).disabled = this.seq === 'static';
    this.ui.scrub.setAttribute('aria-label', t('demo.timeline')); this.ui.speed.setAttribute('aria-label', t('demo.speed'));
    this.ui.bar.replaceChildren(el('label', {}, t('demo.seq'), sel), this.ui.play, el('label', {}, t('demo.speed'), this.ui.speed), this.ui.scrub, this.ui.readout);
    this.updateReadout();
  }

  private renderNotice() {
    const k = this.seq === 'static' ? 'demo.notice.static' : this.seq === 'opencap_squats' ? 'demo.notice.squat' : 'demo.notice.uci';
    this.ui.notice.className = 'tw-notice' + (this.seq === 'static' ? '' : ' cross');
    this.ui.notice.replaceChildren(el('strong', {}, this.seq === 'static' ? t('prov.image') : t('prov.cross')), ' · ', t(k), this.seq !== 'static' ? el('span', { class: 'muted' }, ' ' + t('demo.vlnote')) : '');
  }

  private renderChips() {
    const chip = (k: string, cls: string) => el('span', { class: `chip ${cls}` }, t(k));
    const c: HTMLElement[] = [chip(this.repr === 'reference' ? 'prov.reference' : 'prov.predicted', this.repr === 'reference' ? 'ref' : 'pred'), chip('prov.image', 'img')];
    if (this.seq !== 'static') c.push(chip('prov.cross', 'cross'), chip('prov.precomputed', 'sim'), chip('prov.unvalidated', 'unval'));
    if (this.seq === 'uci_seated_extension') c.push(chip('prov.sync', 'meas'));
    this.ui.chips.replaceChildren(...c);
  }

  private renderChain() {
    const has = this.seq === 'uci_seated_extension' && !!(this.selected && EMG_OF[this.selected]);
    const node = (k: string, on: boolean, cls = '') => el('span', { class: `cn ${on ? 'on' : 'off'} ${cls}` }, t(k));
    this.ui.chain.replaceChildren(el('div', { class: 'chain-title' }, t('chain.title')),
      el('div', { class: 'chain-row' }, node('chain.emg', has), el('span', { class: 'arr' }, '→'), node('chain.exc', has), el('span', { class: 'arr' }, '→'), node('chain.act', has),
        el('span', { class: 'arr no' }, '⇢'), el('span', { class: 'cn off strike' }, t('chain.force')), el('span', { class: 'small muted' }, ' ' + t('chain.force.no'))),
      el('div', { class: 'chain-row' }, node('chain.geom', this.seq !== 'static', 'geo'), el('span', { class: 'small muted' }, t('chain.geom.from'))),
      el('div', { class: 'chain-row' }, el('a', { href: '#lab', class: 'cn on fem' }, t('chain.fem')), el('span', { class: 'small muted' }, t('chain.fem.from'))));
  }

  duration() { const m = this.motions[this.seq]; return m ? m.time[m.time.length - 1] : 1; }

  async setSeq(s: Seq) {
    this.pause(); this.seq = s; this.time = 0;
    if (s !== 'static' && !this.motions[s]) {
      try {
        const m = await getJSON<Motion>(`motion/${s}.json`); this.motions[s] = m;
        const buf = new Int16Array(await getBin(m.vl.bin)); const per = this.vlSurf.V0_femur_frame.length * 3;
        this.vlFrames[s] = Array.from({ length: m.vl.n_frames }, (_, i) => buf.subarray(i * per, (i + 1) * per));
        if (m.emg) this.emg = await getJSON(m.emg);
      } catch (e) { this.ui.notice.append(el('div', { class: 'warn' }, t('err.motion', { e: String(e) }))); this.seq = 'static'; }
    }
    this.ensureVL(); this.renderBar(); this.renderNotice(); this.renderChips(); this.renderChain(); this.buildCharts(); this.apply(); this.setTime(0);
    this.reframe();
  }

  /** Fit the camera to the visible structures over the whole sequence (sampled), so posed limbs stay in view.
   *  Called only on sequence change; language switches never touch the camera. */
  private reframe() {
    const box = new THREE.Box3(); const n = this.seq === 'static' ? 1 : 12;
    for (let k = 0; k < n; k++) {
      if (this.seq !== 'static') this.setTime((k / (n - 1)) * this.duration() * 0.999);
      this.viewer.root.updateMatrixWorld(true);
      this.viewer.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && isVisibleChain(m) && m !== this.ghost && ((m.material as THREE.Material).opacity ?? 1) > 0.05) box.expandByObject(m);
      });
    }
    this.setTime(0);
    this.viewer.frameBox(box, new THREE.Vector3(0.55, 0.12, 1));
  }

  private ensureVL() {
    if (this.vlMesh) return;
    const s = this.vlSurf; const g = new THREE.BufferGeometry(); const pos = new Float32Array(s.V0_femur_frame.length * 3);
    s.V0_femur_frame.forEach((v: number[], i: number) => pos.set(v, 3 * i));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(s.F.flat()); g.computeVertexNormals();
    this.vlMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9534f, roughness: 0.55 }));
    this.vlMesh.matrixAutoUpdate = false; this.vlMesh.userData.sid = 'vastus_lateralis'; this.vlMesh.visible = false;
    this.viewer.root.add(this.vlMesh);
    // reference (undeformed MRI) VL carried rigidly with the femur: shows what the deformation adds to pure skeletal motion
    this.ghost = new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ color: 0x2f6db5, wireframe: true, transparent: true, opacity: 0.18 }));
    this.ghost.matrixAutoUpdate = false; this.ghost.visible = false; this.viewer.root.add(this.ghost);
  }

  toggle() { this.playing ? this.pause() : this.play(); }
  play() {
    if (this.seq === 'static') return;
    this.playing = true; this.ui.play.textContent = t('demo.pause'); this.last = performance.now();
    const step = (now: number) => { if (!this.playing) return; this.setTime((this.time + ((now - this.last) / 1000) * this.speed) % this.duration()); this.last = now; requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  pause() { this.playing = false; if (this.ui.play) this.ui.play.textContent = t('demo.play'); }

  private frameIndex(tm: number) {
    const tt = this.motions[this.seq]!.time; let lo = 0, hi = tt.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt[m] <= tm) lo = m; else hi = m; }
    return tm - tt[lo] < tt[hi] - tm ? lo : hi;
  }

  setTime(tm: number) {
    this.time = tm;
    if (this.seq !== 'static') (this.ui.scrub as HTMLInputElement).value = String(Math.round((tm / this.duration()) * 1000));
    for (const c of this.charts) c.setCursor(tm);
    this.updateReadout(); this.applyFrame();
  }

  private updateReadout() {
    const m = this.motions[this.seq];
    if (!m || this.seq === 'static') { (this.ui.readout as HTMLElement).textContent = ''; return; }
    const i = this.frameIndex(this.time);
    (this.ui.readout as HTMLElement).textContent = `${t('demo.time', { t: fmt(this.time, 2) })} · ${t('demo.knee', { k: fmt(m.q.knee_angle_r[i], 1) })}`;
  }

  applyFrame() {
    const m = this.motions[this.seq];
    if (!m || this.seq === 'static') { for (const [mesh, b] of this.base) { mesh.matrix.copy(b); mesh.matrixWorldNeedsUpdate = true; } this.apply(); if (this.ghost) this.ghost.visible = false; return; }
    const i = this.frameIndex(this.time); const D: Record<string, THREE.Matrix4> = {};
    for (const [b, arr] of Object.entries(m.deltas)) D[b] = m4(arr[i]);
    for (const [mesh, b] of this.base) { const body = m.body_of_structure[mesh.userData.sid]; if (body && D[body]) mesh.matrix.multiplyMatrices(D[body], b); else mesh.matrix.copy(b); mesh.matrixWorldNeedsUpdate = true; }
    const fr = this.vlFrames[this.seq];
    if (this.vlMesh && fr?.length) {
      const q = fr[Math.min(fr.length - 1, Math.round(i / m.vl.frame_step))], s = m.vl.scale, V0 = this.vlSurf.V0_femur_frame;
      const pos = this.vlMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < V0.length; v++) pos.setXYZ(v, V0[v][0] + q[3 * v] * s, V0[v][1] + q[3 * v + 1] * s, V0[v][2] + q[3 * v + 2] * s);
      pos.needsUpdate = true; this.vlMesh.geometry.computeVertexNormals();
      this.vlMesh.matrix.multiplyMatrices(D['femur_r'], this.femRef); this.vlMesh.matrixWorldNeedsUpdate = true;
      if (this.ghost) { this.ghost.matrix.copy(this.vlMesh.matrix); this.ghost.matrixWorldNeedsUpdate = true; }
    }
    this.apply();
    if (this.ghost) this.ghost.visible = this.ghostOn && !!this.vlMesh?.visible;
    this.stripCursor();
  }

  private stripCursor() { for (const c of this.stripCharts) c.setCursor(this.time); }

  private buildStrip() {
    const box = this.ui.strip; if (!box) return; box.replaceChildren(); this.stripCharts = [];
    const m = this.motions[this.seq]; if (!m || this.seq === 'static') { box.append(el('span', { class: 'small muted' }, t('demo.strip.static'))); return; }
    const s = this.selected ? this.info[this.selected] : null; const map = s ? EMG_OF[s.id] : undefined;
    const series: Series[] = [{ t: m.time, y: m.q.knee_angle_r.map((x) => x / 120), color: 'var(--c-knee)', label: `${t('sig.knee')} (0–120°)` }];
    if (this.seq === 'uci_seated_extension' && this.emg && map) series.push({ t: this.emg.time, y: this.emg.channels[map.ch].activation_50hz, color: 'var(--val)', label: `${t('sig.activation')} · ${map.ch}${map.proxy ? ' → VL proxy' : ''}`, width: 2 });
    const b = el('div', { class: 'strip-chart' }); box.append(b, el('span', { class: 'small muted' }, this.seq === 'uci_seated_extension' ? (map ? t('demo.strip.sync') : t('sig.noemg')) : t('demo.strip.noemg')));
    this.stripCharts.push(new LineChart(b, series, { yRange: [0, 1], height: 60 })); this.stripCursor();
  }

  // ------------------------------------------------------------------ signals
  buildCharts() {
    this.buildStrip();
    const box = this.ui.charts; if (!box) return;
    box.replaceChildren(); this.charts = [];
    const add = (title: string, series: Series[], yLabel = '', yRange?: [number, number], note?: string) => {
      const b = el('div', { class: 'chart-box' }, el('div', { class: 'chart-title' }, title)); box.append(b);
      this.charts.push(new LineChart(b, series, { yLabel, yRange, height: 120 }));
      if (note) b.append(el('div', { class: 'small muted' }, note));
    };
    const m = this.motions[this.seq];
    if (!m || this.seq === 'static') { box.append(el('p', { class: 'muted' }, t('demo.notice.static'))); return; }
    add(t('sig.joint'), [{ t: m.time, y: m.q.knee_angle_r, color: 'var(--c-knee)', label: t('sig.knee') },
      ...(m.q.hip_flexion_r ? [{ t: m.time, y: m.q.hip_flexion_r, color: 'var(--obs)', label: t('sig.hip') }] : []),
      ...(m.q.ankle_angle_r ? [{ t: m.time, y: m.q.ankle_angle_r, color: 'var(--ref)', label: t('sig.ankle') }] : [])], '°');
    const s = this.selected ? this.info[this.selected] : null;
    const names = (s?.opensim ?? '').split('|').map((x) => x.trim()).filter((x) => m.muscles?.[x]);
    const cols = ['var(--inf)', 'var(--obs)', 'var(--sim)', 'var(--val)'];
    if (s && names.length) {
      const label = anatName(s.id, s.name);
      add(t('sig.mtu', { m: label }), names.map((n, k) => ({ t: m.time, y: m.muscles[n].mtu_length_mm, color: cols[k % 4], label: n })), 'mm');
      add(t('sig.ma', { m: label }), names.flatMap((n, k) => [{ t: m.time, y: m.muscles[n].knee_moment_arm_mm, color: cols[k % 4], label: `${n} · ${t('sig.knee')}` },
        ...(k === 0 ? [{ t: m.time, y: m.muscles[n].hip_flexion_moment_arm_mm, color: 'var(--off)', label: `${n} · ${t('sig.hip')}`, width: 1 }] : [])]), 'mm');
    } else box.append(el('p', { class: 'small muted' }, t('sig.nomuscle')));
    const map = s ? EMG_OF[s.id] : undefined;
    if (this.seq === 'uci_seated_extension' && this.emg && map) {
      const c = this.emg.channels[map.ch]; const tr = c.raw_mV_250hz.map((_: number, i: number) => i * 0.004);
      const note = [map.proxy ? t('sig.proxy') : '', c.noise_level ? t('sig.noise') : ''].filter(Boolean).join(' ');
      add(t('sig.raw', { c: map.ch }), [{ t: tr, y: c.raw_mV_250hz, color: 'var(--c-emg)', label: t('sig.rawl'), width: 0.5 }], 'mV', undefined, note);
      add(t('sig.bp'), [{ t: tr, y: c.bandpass_mV_250hz, color: 'var(--muted)', label: t('sig.bpl'), width: 0.5 }], 'mV');
      const envN = c.envelope_mV_50hz.map((x: number) => x / Math.max(...c.envelope_mV_50hz));
      add(t('sig.env'), [{ t: this.emg.time, y: envN, color: 'var(--c-exc)', label: t('sig.envelope') }, { t: this.emg.time, y: c.excitation_50hz, color: 'var(--sim)', label: t('sig.excitation'), width: 1 }], '', [0, 1]);
      add(t('sig.act'), [{ t: this.emg.time, y: c.excitation_50hz, color: 'var(--c-grid)', label: t('sig.excitation'), width: 1 }, { t: this.emg.time, y: c.activation_50hz, color: 'var(--val)', label: t('sig.activation'), width: 2 }], '', [0, 1]);
    } else box.append(el('p', { class: 'small muted' }, t('sig.noemg')));
    for (const c of this.charts) c.setCursor(this.time);
  }

  /** test hook: compact state used to verify that language switching preserves the demo state */
  snapshot() {
    const c = this.viewer.camera.position;
    return { seq: this.seq, time: +this.time.toFixed(3), selected: this.selected, repr: this.repr, tab: this.tab, labels: this.labelsOn,
      cam: [c.x, c.y, c.z].map((v) => +v.toFixed(4)), hidden: [...this.hidden].sort(), soft: this.softOp };
  }
}
