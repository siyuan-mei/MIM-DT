// Section D — motion and physiological signal viewer (shared playback clock).
import * as THREE from 'three';
import { AnatomyExplorer } from './anatomy';
import { LineChart } from './charts';
import { el, fmt, getBin, getJSON, provenanceBadge } from './data';

interface MotionData {
  id: string; label: string; provenance: string[]; notes: string; time: number[]; q: Record<string, number[]>;
  deltas: Record<string, number[][]>; body_of_structure: Record<string, string>;
  vl: { bin: string; scale: number; n_frames: number; frame_step: number } | null;
  mtu_length_mm?: number[]; vl_moment_arm_mm?: number[]; emg?: string | null; source_note: string;
}

const m4 = (a: number[]) => new THREE.Matrix4().set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1);

export class MotionViewer {
  data: MotionData | null = null; manifest: any; vlSurf: any;
  t = 0; playing = false; speed = 1; private last = 0;
  charts: LineChart[] = []; private chartBox = el('div', { class: 'charts' });
  private notice = el('div', { class: 'notice' }); private readout = el('div', { class: 'readout' });
  private scrub = el('input', { type: 'range', min: '0', max: '1000', value: '0', 'aria-label': 'Timeline' }) as HTMLInputElement;
  private playBtn = el('button', {}, '▶ Play') as HTMLButtonElement;
  private vlMesh: THREE.Mesh | null = null; private vlFrames: Int16Array[] = []; private femRef = new THREE.Matrix4();
  private emg: any = null;
  active = false;

  constructor(readonly root: HTMLElement, readonly anatomy: AnatomyExplorer) {}

  async load(manifest: any) {
    this.manifest = manifest;
    const sel = el('select', { 'aria-label': 'Motion sequence' }, ...manifest.motion.sequences.map((s: any) => el('option', { value: s.file }, s.label))) as HTMLSelectElement;
    sel.onchange = () => this.open(sel.value);
    this.playBtn.onclick = () => this.toggle();
    const sp = el('select', { 'aria-label': 'Playback speed' }, ...[0.25, 0.5, 1, 2].map((v) => el('option', { value: String(v), selected: v === 1 }, `${v}×`))) as HTMLSelectElement;
    sp.onchange = () => (this.speed = +sp.value);
    this.scrub.oninput = () => { this.pause(); this.setTime((+this.scrub.value / 1000) * this.duration()); };
    const showSoft = el('input', { type: 'checkbox' }) as HTMLInputElement;
    showSoft.onchange = () => { this.anatomy.softTissueInMotion = showSoft.checked; this.applyFrame(); };
    const enter = el('button', { class: 'primary', onclick: () => this.activate(!this.active) }, 'Animate the 3-D model') as HTMLButtonElement;
    this.root.append(el('div', { class: 'motion' },
      el('div', { class: 'motion-controls' }, el('label', {}, 'Sequence ', sel), enter, this.playBtn, el('label', {}, 'Speed ', sp),
        el('label', { class: 'small' }, showSoft, ' show other soft tissue (rigidly attached, NOT deformed)')),
      this.notice, el('div', { class: 'timeline' }, this.scrub), this.readout, this.chartBox));
    (this as any)._enter = enter;
    this.vlSurf = await getJSON('deformation/vl_surface.json');
    const f = this.vlSurf.femur_ref_pose; this.femRef = m4(f.flat ? f.flat() : f);
    await this.open(manifest.motion.sequences[0].file);
  }

  duration() { return this.data ? this.data.time[this.data.time.length - 1] : 1; }

  async open(file: string) {
    this.pause();
    this.data = await getJSON<MotionData>(file);
    const d = this.data;
    this.notice.replaceChildren(el('strong', {}, 'Data provenance: '), provenanceBadge(d.provenance), ' ', d.source_note);
    this.vlFrames = [];
    if (d.vl) {
      const buf = await getBin(d.vl.bin); const all = new Int16Array(buf); const per = this.vlSurf.V0_femur_frame.length * 3;
      for (let i = 0; i < d.vl.n_frames; i++) this.vlFrames.push(all.subarray(i * per, (i + 1) * per));
    }
    this.emg = d.emg ? await getJSON(d.emg) : null;
    this.buildCharts();
    this.setTime(0);
  }

  private buildCharts() {
    const d = this.data!; this.chartBox.replaceChildren(); this.charts = [];
    const add = (title: string, series: any[], yLabel: string, yRange?: [number, number]) => {
      const box = el('div', { class: 'chart-box' }, el('div', { class: 'chart-title' }, title)); this.chartBox.append(box);
      this.charts.push(new LineChart(box, series, { yLabel, yRange }));
    };
    add('Joint angles (OpenSim coordinates)', [
      { t: d.time, y: d.q.knee_angle_r, color: '#b5483f', label: 'knee flexion' },
      ...(d.q.hip_flexion_r ? [{ t: d.time, y: d.q.hip_flexion_r, color: '#3f6fb5', label: 'hip flexion' }] : []),
      ...(d.q.ankle_angle_r ? [{ t: d.time, y: d.q.ankle_angle_r, color: '#6a9a3f', label: 'ankle' }] : [])], 'deg');
    if (d.mtu_length_mm) add('Vastus lateralis musculotendon length (personalized OpenSim path)', [{ t: d.time, y: d.mtu_length_mm, color: '#7a4ea0', label: 'VL MTU length' }], 'mm');
    if (this.emg) {
      const e = this.emg; const tt = e.emg_vm_bandpass_250hz.mV.map((_: number, i: number) => i * e.emg_vm_bandpass_250hz.dt);
      add('Measured sEMG, vastus medialis (band-pass 20–450 Hz)', [{ t: tt, y: e.emg_vm_bandpass_250hz.mV, color: '#888', label: 'VM sEMG', width: 0.6 }], 'mV');
      add('Excitation → activation (first-order dynamics, τ 15/50 ms)', [
        { t: e.time, y: e.excitation.VM, color: '#c9a', label: 'excitation e (VM)' },
        { t: e.time, y: e.activation_VM, color: '#2e8b57', label: 'activation a (VM→VL proxy)', width: 2 }], 'a.u.', [0, 1]);
    } else {
      this.chartBox.append(el('p', { class: 'muted' }, 'No EMG exists for this motion trial (OpenCap public session); activation is not shown rather than invented.'));
    }
  }

  activate(on: boolean) {
    this.active = on; (this as any)._enter.textContent = on ? 'Back to static anatomy' : 'Animate the 3-D model';
    if (on) { this.ensureVL(); document.getElementById('anatomy')?.scrollIntoView({ behavior: 'smooth' }); }
    if (this.vlMesh) this.vlMesh.visible = on;
    this.applyFrame();
  }

  private ensureVL() {
    if (this.vlMesh) return;
    const s = this.vlSurf; const g = new THREE.BufferGeometry();
    const pos = new Float32Array(s.V0_femur_frame.length * 3); s.V0_femur_frame.forEach((v: number[], i: number) => pos.set(v, 3 * i));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(s.F.flat());
    g.computeVertexNormals();
    this.vlMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9534f, roughness: 0.55 }));
    this.vlMesh.matrixAutoUpdate = false; this.vlMesh.name = 'vl_deforming'; this.vlMesh.userData.sid = 'vastus_lateralis';
    this.anatomy.viewer.root.add(this.vlMesh);
  }

  toggle() { this.playing ? this.pause() : this.play(); }
  play() {
    if (!this.active) this.activate(true);
    this.playing = true; this.playBtn.textContent = '❚❚ Pause'; this.last = performance.now();
    const step = (now: number) => { if (!this.playing) return; this.setTime((this.t + ((now - this.last) / 1000) * this.speed) % this.duration()); this.last = now; requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  pause() { this.playing = false; this.playBtn.textContent = '▶ Play'; }

  setTime(t: number) {
    this.t = t; const d = this.data!; this.scrub.value = String(Math.round((t / this.duration()) * 1000));
    for (const c of this.charts) c.setCursor(t);
    const i = this.frameIndex(t);
    this.readout.textContent = `t = ${fmt(t, 2)} s · knee flexion ${fmt(d.q.knee_angle_r[i], 1)}°` +
      (this.emg ? ` · activation ${fmt(this.emg.activation_VM[Math.min(this.emg.time.length - 1, Math.round(t / (this.emg.time[1] - this.emg.time[0])))], 2)}` : '') +
      (d.mtu_length_mm ? ` · VL MTU ${fmt(d.mtu_length_mm[i], 1)} mm` : '');
    this.applyFrame();
  }

  private frameIndex(t: number) {
    const tt = this.data!.time; let lo = 0, hi = tt.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt[m] <= t) lo = m; else hi = m; }
    return t - tt[lo] < tt[hi] - t ? lo : hi;
  }

  private applyFrame() {
    if (!this.data) return;
    const anat = this.anatomy;
    if (!this.active) { anat.setNodeDelta(() => null, null); this.setSoftVisibility(true); return; }
    const i = this.frameIndex(this.t); const d = this.data;
    const deltas: Record<string, THREE.Matrix4> = {};
    for (const [b, arr] of Object.entries(d.deltas)) deltas[b] = m4(arr[i]);
    anat.setNodeDelta((id) => d.body_of_structure[id] ?? null, deltas);
    this.setSoftVisibility(anat.softTissueInMotion);
    if (this.vlMesh && d.vl && this.vlFrames.length) {
      const k = Math.min(this.vlFrames.length - 1, Math.round(i / d.vl.frame_step));
      const q = this.vlFrames[k], s = d.vl.scale, V0 = this.vlSurf.V0_femur_frame;
      const pos = this.vlMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < V0.length; v++) pos.setXYZ(v, V0[v][0] + q[3 * v] * s, V0[v][1] + q[3 * v + 1] * s, V0[v][2] + q[3 * v + 2] * s);
      pos.needsUpdate = true; this.vlMesh.geometry.computeVertexNormals();
      this.vlMesh.matrix.multiplyMatrices(deltas['femur_r'], this.femRef); this.vlMesh.matrixWorldNeedsUpdate = true;
    }
    anat.viewer.invalidate();
  }

  private setSoftVisibility(showSoft: boolean) {
    this.anatomy.apply();                      // reset to the explorer's visibility state
    if (!this.active) return;
    for (const [id, m] of Object.entries(this.anatomy.meshes)) {
      const s = this.anatomy.info[id]; if (!s || s.tissue === 'bone') continue;
      // static VL is replaced by the deforming VL; other soft tissue optional (rigid, not deformed)
      for (const mesh of [m.ref, m.pred]) if (mesh && (!showSoft || id === 'vastus_lateralis')) mesh.visible = false;
    }
  }
}
