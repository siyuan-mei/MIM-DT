// Homepage hero: one clip, one clock. Whole limb (bones rigid, from the clip's own per-frame body transforms) + VL surface
// from exact solver frames of the selected clip, and a synchronized femur-fixed inset that shows the local belly shape.
// The bone transform is applied exactly once: VL world = Δ_femur(t) · femRef · x_femurFrame(t).
import * as THREE from 'three';
import { Viewer } from './viewer';
import { LineChart } from './charts';
import { DATA, el, fmt, getBin, getJSON } from './data';
import { t, onLang, getLang } from './i18n';

export interface ClipMeta { id: string; file: string; action: string; mode: 'active' | 'passive'; kind: 'fem' | 'geometric' | 'rigid';
  label: Record<string, string>; provenance: Record<string, string>; video?: string; poster?: string }
export interface Clip {
  id: string; action: string; mode: string; kind: string; pair: string | null; time: number[]; knee_deg: number[]; activation: number[] | null;
  vl: { bin: string; scale_m: number; tolerance_m: number; n_frames: number; encoding: string };
  bones: Record<string, number[][]>; body_of_structure: Record<string, string>; scalars?: Record<string, number[]>;
  label: Record<string, string>; provenance: Record<string, string>; variant?: Record<string, unknown>; run?: string;
}
const m4 = (a: ArrayLike<number>) => new THREE.Matrix4().set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1);
const BONE_BODY: Record<string, string> = { pelvis: 'pelvis', femur: 'femur_r', tibia: 'tibia_r', fibula: 'tibia_r', patella: 'patella_r', talus: 'talus_r',
  calcaneus: 'calcn_r', navicular: 'calcn_r', cuboid: 'calcn_r', lateral_cuneiform: 'calcn_r', intermediate_cuneiform: 'calcn_r', medial_cuneiform: 'calcn_r', phalanges: 'toes_r' };
const VL_RED = 0xc8473d;

export class Hero {
  main!: Viewer; inset: Viewer | null = null; meta: any; index!: { default: string; clips: ClipMeta[] };
  clips: Record<string, Clip> = {}; frames: Record<string, Int16Array> = {}; cur!: Clip;
  V0!: Float32Array; F!: Uint32Array; femRef = new THREE.Matrix4(); femRefInv = new THREE.Matrix4();
  bones: { mesh: THREE.Mesh; base: THREE.Matrix4; body: string }[] = []; context: { mesh: THREE.Mesh; base: THREE.Matrix4; sid: string }[] = [];
  vl!: THREE.Mesh; vlInset: THREE.Mesh | null = null; ghost!: THREE.Mesh; patInset: THREE.Mesh | null = null; femInset: THREE.Mesh | null = null;
  frame = 0; playing = false; speed = 1; colorMode: 'anatomy' | 'disp' = 'anatomy'; ghostOn = false; contextOn = false; insetOn = typeof matchMedia === 'function' ? !matchMedia('(max-width: 640px)').matches : true;
  private last = 0; private acc = 0; private charts: LineChart[] = []; private ui: Record<string, HTMLElement> = {};
  ready: Promise<void>; private resolveReady!: () => void;
  private clipReq = 0; private insetLoading: Promise<void> | null = null; private contextLoading: Promise<void> | null = null;
  /** V4 perf: per-mesh local bounds (computed once) so reframe() does not re-pose the scene */
  private vlBoundsCache: Record<string, THREE.Box3[]> = {};

  constructor(readonly root: HTMLElement) { this.ready = new Promise((r) => (this.resolveReady = r)); }

  // ------------------------------------------------------------------ build
  async load() {
    const vp = el('div', { class: 'hero-vp', tabindex: '0', 'aria-label': t('hm.viewer.aria') });
    const main = el('div', { class: 'hero-main' }); const inset = el('div', { class: 'hero-inset' });
    this.ui.insetLbl = el('div', { class: 'hero-inset-lbl' }); this.ui.prov = el('div', { class: 'hero-prov' });
    this.ui.status = el('div', { class: 'hero-status' });
    vp.append(main, inset, this.ui.insetLbl, this.ui.prov, this.ui.status);
    this.ui.bar = el('div', { class: 'hero-bar' }); this.ui.strip = el('div', { class: 'hero-strip' });
    this.root.append(vp, this.ui.bar, this.ui.strip);
    this.ui.vp = vp; this.ui.insetBox = inset; inset.hidden = !this.insetOn; this.ui.insetLbl.hidden = !this.insetOn;
    vp.addEventListener('keydown', (e) => this.key(e as KeyboardEvent));
    this.main = new Viewer(main, { maxDpr: 1.5, background: '--viewport-bg' });
    this.main.camera.fov = 30;
    const qs = new URLSearchParams(location.search);
    const [meta, index, surf, g] = await Promise.all([getJSON('anatomy/anatomy.json'), getJSON<any>('clips/index.json'), getJSON<any>('deformation/vl_surface.json'),
      this.main.loadGLB(DATA + 'anatomy/bones_hero.glb')]);          // compact bones-only mesh (identical vertices); tissues load on demand
    this.meta = meta; this.index = index;
    this.V0 = new Float32Array(surf.V0_femur_frame.flat()); this.F = new Uint32Array(surf.F.flat());
    const f = surf.femur_ref_pose; this.femRef = m4([...f[0], ...f[1], ...f[2]]); this.femRefInv = this.femRef.clone().invert();
    this.prepareLimb(g); this.makeVL();
    this.buildBar(); onLang(() => this.renderText());
    const start = this.index.clips.some((c) => c.id === qs.get('clip')) ? qs.get('clip')! : this.index.default;
    await this.setClip(start, true);
    if (qs.has('frame')) this.setFrame(+qs.get('frame')!);
    if (this.insetOn) await this.ensureInset();
    this.resolveReady();
  }

  /** femur-fixed close-up: its own small renderer, created only when shown (hidden by default on phones) */
  ensureInset(): Promise<void> {
    if (!this.insetLoading) this.insetLoading = (async () => {
      this.inset = new Viewer(this.ui.insetBox, { maxDpr: 1.5, background: '--viewport-inset' }); this.inset.camera.fov = 28;
      const lab = await this.inset.loadGLB(DATA + 'deformation/lab_bones.glb'); this.prepareInset(lab);
      this.vlInset = new THREE.Mesh(this.vl.geometry, this.vl.material); this.vlInset.matrixAutoUpdate = false; this.inset.root.add(this.vlInset);   // shares the drawn geometry
      const gi = new THREE.Mesh(this.ghost.geometry, this.ghost.material); gi.matrixAutoUpdate = false; gi.visible = false; this.inset.root.add(gi); this.ghost.userData.inset = gi;
      this.frameInset(); this.apply();
    })();
    return this.insetLoading;
  }

  /** other tissues (rigid, follow one body) come from the full reference GLB, fetched only when switched on */
  ensureContext(): Promise<void> {
    if (!this.contextLoading) this.contextLoading = (async () => {
      const g = await this.main.loadGLB(DATA + this.meta.glb.reference); this.prepareLimb(g, true); this.apply();
    })();
    return this.contextLoading;
  }

  private prepareLimb(g: THREE.Object3D, contextOnly = false) {
    g.updateMatrixWorld(true);
    const info: Record<string, any> = {}; for (const s of this.meta.structures) info[s.id] = s;
    const meshes: THREE.Mesh[] = []; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
      let id = ''; for (let o: THREE.Object3D | null = m; o && o !== g; o = o.parent) { const n = o.name.replace(/_\d+$/, ''); if (info[n]) { id = n; break; } }
      if (id === 'vastus_lateralis') { m.parent?.remove(m); continue; }       // the VL is drawn from solver frames instead
      if (contextOnly && BONE_BODY[id]) { m.parent?.remove(m); continue; }  // bones already come from bones_hero.glb
      const M = m.matrixWorld.clone(); this.main.root.add(m); m.matrixAutoUpdate = false; m.matrix.copy(M);
      const tissue = info[id]?.tissue ?? 'other'; m.userData.sid = id;
      if (BONE_BODY[id]) {
        m.material = new THREE.MeshStandardMaterial({ color: 0xe9e2d3, roughness: 0.7 }); this.bones.push({ mesh: m, base: M, body: BONE_BODY[id] });
      } else {
        m.material = new THREE.MeshStandardMaterial({ color: new THREE.Color(info[id]?.color ?? '#b88'), roughness: 0.65, transparent: true, opacity: 0.35, depthWrite: false });
        m.visible = false; m.userData.tissue = tissue; this.context.push({ mesh: m, base: M, sid: id });
      }
      m.geometry.computeVertexNormals(); m.geometry.computeBoundingBox();
    }
    for (const c of [...g.children]) if (!(c as THREE.Mesh).isMesh) g.remove(c);
  }

  private prepareInset(lab: THREE.Object3D) {
    lab.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.material = new THREE.MeshStandardMaterial({ color: 0xe9e2d3, roughness: 0.7 }); m.geometry.computeVertexNormals();
      if (/patella/.test(o.name) || /patella/.test(o.parent?.name ?? '')) this.patInset = m; else this.femInset = m;
    });
    lab.updateMatrixWorld(true);
    for (const m of [this.femInset, this.patInset]) if (m) { const M = m.matrixWorld.clone(); this.inset!.root.add(m); m.matrixAutoUpdate = false; m.matrix.copy(M); m.userData.base = M; }
  }

  private makeVL() {
    const mk = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.V0.slice(), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.V0.length).fill(1), 3)); g.setIndex(new THREE.BufferAttribute(this.F, 1)); g.computeVertexNormals(); return g; };
    const geo = mk();
    const mat = new THREE.MeshStandardMaterial({ color: VL_RED, roughness: 0.5 });
    this.vl = new THREE.Mesh(geo, mat); this.vl.matrixAutoUpdate = false; this.vl.userData.sid = 'vastus_lateralis'; this.main.root.add(this.vl);
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(this.V0.slice(), 3)); gg.setIndex(new THREE.BufferAttribute(this.F, 1));
    this.ghost = new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ color: 0x2f6db5, wireframe: true, transparent: true, opacity: 0.25 }));
    this.ghost.matrixAutoUpdate = false; this.ghost.visible = false; this.main.root.add(this.ghost);
  }

  // ------------------------------------------------------------------ clips
  async setClip(id: string, reframe = false) {
    const meta = this.index.clips.find((c) => c.id === id); if (!meta) throw new Error(`unknown clip ${id}`);
    const req = ++this.clipReq;                     // rapid switching: only the latest request may change what is drawn
    if (!this.clips[id]) {
      const c = await getJSON<Clip>(meta.file); const buf = await getBin(c.vl.bin);
      const q = new Int16Array(buf); if (q.length !== c.vl.n_frames * this.V0.length) throw new Error(`clip ${id}: ${q.length} values, expected ${c.vl.n_frames * this.V0.length}`);
      this.clips[id] = c; this.frames[id] = q;
    }
    if (req !== this.clipReq) return;
    const prevAction = this.cur?.action; const tm = this.cur ? this.cur.time[this.frame] : 0;
    this.cur = this.clips[id];
    // same action (active <-> passive control): keep time and camera; new action: reframe
    this.frame = prevAction === this.cur.action ? this.nearest(tm) : 0;
    if (reframe || prevAction !== this.cur.action) this.reframe();
    this.buildStrip(); this.renderText(); this.syncBar(); this.apply();
  }

  private nearest(tm: number) { const T = this.cur.time; let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= tm) lo = m; else hi = m; } return tm - T[lo] < T[hi] - tm ? lo : hi; }

  /** world matrix of a body at frame i (Δ_b(i), 3x4 row-major in the clip) */
  delta(body: string, i: number) { const d = this.cur.bones[body]; return d ? m4(d[i]) : new THREE.Matrix4(); }

  /** decoded VL vertex positions (femur frame, m) of frame i of the current clip — exactly what is drawn */
  vlFrame(i: number, out = new Float32Array(this.V0.length)) {
    const q = this.frames[this.cur.id], s = this.cur.vl.scale_m, n = this.V0.length, o = i * n;
    for (let k = 0; k < n; k++) out[k] = this.V0[k] + q[o + k] * s;
    return out;
  }

  apply() {
    const i = this.frame;
    for (const b of this.bones) { b.mesh.matrix.multiplyMatrices(this.delta(b.body, i), b.base); b.mesh.matrixWorldNeedsUpdate = true; }
    for (const c of this.context) {
      c.mesh.visible = this.contextOn;
      if (this.contextOn) { const body = this.cur.body_of_structure[c.sid]; c.mesh.matrix.multiplyMatrices(body ? this.delta(body, i) : new THREE.Matrix4(), c.base); c.mesh.matrixWorldNeedsUpdate = true; }
    }
    const pos = this.vl.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.vlFrame(i, pos.array as Float32Array); pos.needsUpdate = true; this.vl.geometry.computeVertexNormals();
    this.colorize(pos.array as Float32Array);
    const Df = this.delta('femur_r', i);
    this.vl.matrix.multiplyMatrices(Df, this.femRef); this.vl.matrixWorldNeedsUpdate = true;     // bone transform applied once
    this.ghost.matrix.copy(this.vl.matrix); this.ghost.matrixWorldNeedsUpdate = true; this.ghost.visible = this.ghostOn;
    const gi = this.ghost.userData.inset as THREE.Mesh | undefined; if (gi) gi.visible = this.ghostOn;
    // inset (femur frame): VL identity, patella = femRef^-1 Δf^-1 Δp femRef
    if (this.vlInset) { this.vlInset.matrix.identity(); this.vlInset.matrixWorldNeedsUpdate = true; }
    if (this.patInset) {
      const P = new THREE.Matrix4().multiplyMatrices(this.femRefInv, Df.clone().invert()).multiply(this.delta('patella_r', i)).multiply(this.femRef);
      this.patInset.matrix.multiplyMatrices(P, this.patInset.userData.base); this.patInset.matrixWorldNeedsUpdate = true;
    }
    for (const c of this.charts) c.setCursor(this.cur.time[i]);
    (this.ui.scrub as HTMLInputElement).value = String(i);
    this.ui.readout.textContent = `${t('hm.t', { t: fmt(this.cur.time[i], 2) })} · ${t('hm.knee', { k: fmt(this.cur.knee_deg[i], 1) })}` +
      (this.cur.activation ? ` · a = ${fmt(this.cur.activation[i], 2)}` : ` · a = 0 (${t('hm.passive.short')})`);
    this.main.invalidate(); this.inset?.invalidate();
  }

  private colorize(P: Float32Array) {
    const col = this.vl.geometry.getAttribute('color') as THREE.BufferAttribute; const mat = this.vl.material as THREE.MeshStandardMaterial;
    if (this.colorMode === 'anatomy') { if (mat.vertexColors) { mat.vertexColors = false; mat.color.set(VL_RED); mat.needsUpdate = true; } return; }
    if (!mat.vertexColors) { mat.vertexColors = true; mat.color.set(0xffffff); mat.needsUpdate = true; }
    const c = new THREE.Color(), A = col.array as Float32Array, vmax = 0.03;    // 0–30 mm, true scale (1x), no magnification
    for (let k = 0; k < P.length / 3; k++) {
      const d = Math.hypot(P[3 * k] - this.V0[3 * k], P[3 * k + 1] - this.V0[3 * k + 1], P[3 * k + 2] - this.V0[3 * k + 2]);
      const s = Math.min(1, d / vmax); c.setHSL(0.66 - 0.66 * s, 0.75, 0.48); A.set([c.r, c.g, c.b], 3 * k);
    }
    col.needsUpdate = true;
  }

  /** fixed camera per action: union of drawn geometry over the clip (sampled); inset framed on the VL in the femur frame */
  private reframe() {
    // V4: bounds without re-posing the scene (was 8 full apply() passes): posed local bounding boxes of the bones and the
    // decoded VL frame bounds, at 8 samples of the clip. Conservative (box of a transformed box), camera only.
    const box = new THREE.Box3(); const n = this.cur.time.length; const tmp = new THREE.Box3(); const M = new THREE.Matrix4();
    for (let k = 0; k < 8; k++) {
      const i = Math.round((k / 7) * (n - 1));
      for (const b of this.bones) if (!/pelvis/.test(b.mesh.userData.sid)) { tmp.copy(b.mesh.geometry.boundingBox!).applyMatrix4(M.multiplyMatrices(this.delta(b.body, i), b.base)); box.union(tmp); }
      box.union(tmp.copy(this.vlBounds(i)).applyMatrix4(M.multiplyMatrices(this.delta('femur_r', i), this.femRef)));
    }
    // lateral views (ground z = right = lateral for the right limb; OpenSim femur frame z = lateral): the knee moves in the image plane
    this.main.frameBox(box, new THREE.Vector3(0.18, 0.1, 1), 1.06, this.insetOn ? 0.66 : 1);
    this.frameInset();
  }
  private vlBounds(i: number) {
    const id = this.cur.id; const c = (this.vlBoundsCache[id] ??= []);
    if (!c[i]) { const P = this.vlFrame(i); const b = new THREE.Box3(); const v = new THREE.Vector3(); for (let k = 0; k < P.length; k += 3) b.expandByPoint(v.set(P[k], P[k + 1], P[k + 2])); c[i] = b; }
    return c[i];
  }
  private frameInset() {
    if (!this.inset || !this.vlInset) return;
    const ib = new THREE.Box3(); this.inset.root.updateMatrixWorld(true); ib.expandByObject(this.vlInset);
    if (this.patInset) ib.expandByObject(this.patInset);
    this.inset.frameBox(ib, new THREE.Vector3(0.3, 0.05, 1));
  }

  // ------------------------------------------------------------------ UI
  private buildBar() {
    const b = (cls: string, on: () => void) => { const x = el('button', { type: 'button', class: cls }); x.onclick = on; return x; };
    this.ui.play = b('btn primary', () => this.toggle());
    this.ui.scrub = el('input', { type: 'range', min: '0', max: '1', step: '1', value: '0', class: 'hero-scrub' });
    (this.ui.scrub as HTMLInputElement).oninput = (e) => { this.pause(); this.frame = +(e.target as HTMLInputElement).value; this.apply(); };
    this.ui.readout = el('span', { class: 'hero-readout' });
    this.ui.modes = el('div', { class: 'seg', role: 'group' }); this.ui.actions = el('div', { class: 'seg', role: 'group' });
    this.ui.more = el('details', { class: 'hero-more' });
    this.ui.bar.append(this.ui.play, this.ui.scrub, this.ui.readout, this.ui.actions, this.ui.modes, this.ui.more);
  }

  private syncBar() {
    const s = this.ui.scrub as HTMLInputElement; s.max = String(this.cur.time.length - 1);
    const actions = [...new Set(this.index.clips.map((c) => c.action))];
    this.ui.actions.replaceChildren(...actions.map((a) => {
      const m = this.index.clips.find((c) => c.action === a && c.mode === this.cur.mode) ?? this.index.clips.find((c) => c.action === a)!;
      const x = el('button', { type: 'button', 'data-action': a, 'aria-pressed': String(a === this.cur.action) }, t(`hm.action.${a}`)); x.onclick = () => this.setClip(m.id); return x;
    }));
    const modes = this.index.clips.filter((c) => c.action === this.cur.action);
    this.ui.modes.replaceChildren(...(modes.length > 1 ? modes : []).map((m) => {
      const x = el('button', { type: 'button', 'data-mode': m.mode, 'aria-pressed': String(m.id === this.cur.id) }, t(`hm.mode.${m.mode}`)); x.onclick = () => this.setClip(m.id); return x;
    }));
    const chk = (k: string, v: boolean, on: (x: boolean) => void) => el('label', { class: 'chk' },
      el('input', { type: 'checkbox', checked: v, 'data-opt': k, onchange: (e: Event) => { on((e.target as HTMLInputElement).checked); this.apply(); } }), ' ' + t(`hm.opt.${k}`));
    const sel = el('select', { 'data-opt': 'color', onchange: (e: Event) => { this.colorMode = (e.target as HTMLSelectElement).value as any; this.apply(); } },
      el('option', { value: 'anatomy', selected: this.colorMode === 'anatomy' }, t('hm.color.anatomy')), el('option', { value: 'disp', selected: this.colorMode === 'disp' }, t('hm.color.disp')));
    this.ui.more.replaceChildren(el('summary', {}, t('hm.more')), el('div', { class: 'hero-opts' },
      chk('ghost', this.ghostOn, (x) => (this.ghostOn = x)), chk('context', this.contextOn, (x) => { this.contextOn = x; if (x) this.ensureContext(); }),
      chk('inset', this.insetOn, (x) => { this.insetOn = x; this.ui.insetBox.hidden = !x; this.ui.insetLbl.hidden = !x; if (x) this.ensureInset().then(() => { this.inset!.resize(); this.reframe(); }); else this.reframe(); }),
      el('label', {}, t('hm.color'), ' ', sel),
      el('button', { type: 'button', class: 'btn', onclick: () => { this.main.resetCamera(); this.inset?.resetCamera(); } }, t('hm.reset'))));
  }

  private buildStrip() {
    this.ui.strip.replaceChildren(); this.charts = [];
    const T = this.cur.time;
    const knee = el('div', { class: 'strip-row' }); this.ui.strip.append(knee);
    this.charts.push(new LineChart(knee, [{ t: T, y: this.cur.knee_deg, color: 'var(--c-knee)', label: t('hm.strip.knee') + ' (°)' }], { height: 54 }));
    // always two rows (stable geometry across clips): a clip without an activation trace gets a fixed-height placeholder row
    const act = el('div', { class: 'strip-row' }); this.ui.strip.append(act);
    if (this.cur.activation) this.charts.push(new LineChart(act, [{ t: T, y: this.cur.activation, color: VL_RED_CSS, label: t('hm.strip.act'), width: 2 }], { height: 54, yRange: [0, 1] }));
    else act.append(el('div', { class: 'strip-none' }, t('hm.strip.noact')));
  }

  renderText() {
    if (!this.cur) return;
    const L = getLang();
    this.ui.prov.textContent = this.cur.provenance[L] ?? this.cur.provenance.en;
    this.ui.insetLbl.textContent = t('hm.inset');
    this.ui.status.textContent = '';
    this.ui.play.textContent = this.playing ? t('hm.pause') : t('hm.play');
    this.syncBar(); this.buildStrip(); this.apply();
  }

  // ------------------------------------------------------------------ playback
  toggle() { this.playing ? this.pause() : this.play(); }
  play() {
    if (this.playing) return; this.playing = true; this.ui.play.textContent = t('hm.pause'); this.last = performance.now(); this.acc = this.cur.time[this.frame];
    const step = (now: number) => {
      if (!this.playing) return;
      const T = this.cur.time, dur = T[T.length - 1];
      this.acc = (this.acc + ((now - this.last) / 1000) * this.speed) % dur; this.last = now;
      const f = this.nearest(this.acc); if (f !== this.frame) { this.frame = f; this.apply(); }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  pause() { this.playing = false; if (this.ui.play) this.ui.play.textContent = t('hm.play'); }
  setFrame(i: number) { this.pause(); this.frame = Math.max(0, Math.min(this.cur.time.length - 1, i)); this.apply(); }

  private key(e: KeyboardEvent) {
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); this.toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); this.setFrame(this.frame + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.setFrame(this.frame - 1); }
    else if (e.key === 'Home') { e.preventDefault(); this.setFrame(0); }
  }

  // ------------------------------------------------------------------ test / capture hooks
  /** resolved clear colours of the main view and inset (QA hook: they must follow the OS palette) */
  clearColors() { return { main: this.main?.clearColor ?? null, inset: this.inset?.clearColor ?? null }; }

  snapshot() {
    const c = this.main.camera.position;
    return { clip: this.cur.id, frame: this.frame, time: this.cur.time[this.frame], playing: this.playing, color: this.colorMode, ghost: this.ghostOn,
      context: this.contextOn, inset: this.insetOn, cam: [c.x, c.y, c.z].map((x) => +x.toFixed(4)) };
  }
  /** world positions of the DRAWN VL vertices (indices) after the renderer's own matrices */
  drawnWorld(idx: number[]) {
    this.main.root.updateMatrixWorld(true);
    const p = this.vl.geometry.getAttribute('position') as THREE.BufferAttribute, M = this.vl.matrixWorld, v = new THREE.Vector3();
    return idx.map((k) => v.fromBufferAttribute(p, k).applyMatrix4(M).toArray());
  }
  femurWorld() { return this.delta('femur_r', this.frame).multiply(this.femRef).toArray(); }
  /** synchronous render of the current frame (video capture with an identical camera) */
  renderNow() { this.main.renderer.render(this.main.scene, this.main.camera); this.inset?.renderer.render(this.inset.scene, this.inset.camera); }
}
const VL_RED_CSS = '#c8473d';
