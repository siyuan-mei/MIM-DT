// Three.js viewer: on-demand rendering, capped device-pixel-ratio, picking, per-object visibility.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface PartInfo {
  id: string; name: string; tissue: string; source?: string;
  [k: string]: unknown;
}

export class Viewer {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  readonly root = new THREE.Group();
  private needsRender = true;
  private raf = 0;
  private home = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  private ray = new THREE.Raycaster();
  frameTimes: number[] = [];
  onPick?: (obj: THREE.Mesh | null) => void;
  onRender?: () => void;
  maxDpr = 1.5;
  frames = 0;
  /** false while the canvas is scrolled out of view or the tab is hidden: rendering is suspended (needsRender is kept) */
  onScreen = true;

  /** CSS custom property that gives the clear colour (resolved on the host element, so it follows the OS light/dark palette) */
  readonly bgToken: string;
  clearColor = '';
  private mq: MediaQueryList | null = null; private onScheme = () => this.applyTheme();

  constructor(readonly el: HTMLElement, opts: { maxDpr?: number; background?: string } = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.maxDpr = opts.maxDpr ?? 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxDpr));
    this.bgToken = opts.background ?? '--viewport-bg';
    this.applyTheme();
    this.mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    this.mq?.addEventListener('change', this.onScheme);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.005, 50);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener('change', () => this.invalidate());
    this.scene.add(this.root);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8178, 2.2));
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(0.6, 1.0, 1.4);
    this.camera.add(d); this.scene.add(this.camera);
    new ResizeObserver(() => this.resize()).observe(el);
    if (typeof IntersectionObserver === 'function') new IntersectionObserver((es) => { this.onScreen = es[es.length - 1].isIntersecting; }).observe(el);
    this.resize();
    let down = { x: 0, y: 0 };
    this.renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) this.pick(e);
    });
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!this.needsRender || !this.onScreen || document.hidden) return;
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      this.frames++;
      this.onRender?.();
      this.frameTimes.push(performance.now() - t0);
      if (this.frameTimes.length > 240) this.frameTimes.shift();
      this.needsRender = false;
    };
    loop();
  }

  setMaxDpr(dpr: number) { this.maxDpr = dpr; this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dpr)); this.resize(); }
  invalidate() { this.needsRender = true; }
  /** clear colour from the computed token on the host; called at mount and on every OS scheme change (scene, camera, time and
   *  material/tissue colours are untouched) */
  applyTheme() {
    const v = getComputedStyle(this.el).getPropertyValue(this.bgToken).trim() || '#edf1f4';
    this.clearColor = v; this.renderer.setClearColor(new THREE.Color(v), 1); this.invalidate();
  }

  resize() {
    const w = this.el.clientWidth || 300, h = this.el.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.invalidate();
  }

  async loadGLB(url: string): Promise<THREE.Group> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return gltf.scene;
  }

  frame(obj: THREE.Object3D, dir = new THREE.Vector3(0.15, 0.1, 1)) {
    this.frameBox(new THREE.Box3().setFromObject(obj), dir);
  }

  /** Frame an explicit world-space box (e.g. the union of posed meshes over a motion sequence). */
  frameBox(box: THREE.Box3, dir = new THREE.Vector3(0.15, 0.1, 1), margin = 1.08, fitFrac = 1) {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()); const d = dir.clone().normalize();
    // camera basis for this view direction; fit the projected box extents to BOTH the vertical and horizontal field of view
    const up = new THREE.Vector3(0, 1, 0); const right = new THREE.Vector3().crossVectors(up, d).normalize(); const u = new THREE.Vector3().crossVectors(d, right);
    let hw = 0, hh = 0, hd = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c);
      hw = Math.max(hw, Math.abs(p.dot(right))); hh = Math.max(hh, Math.abs(p.dot(u))); hd = Math.max(hd, Math.abs(p.dot(d)));
    }
    const tv = Math.tan((this.camera.fov * Math.PI) / 360), th = tv * this.camera.aspect;
    const dist = Math.max(hh / tv, hw / (th * fitFrac)) * margin + hd;
    // content occupies the left fitFrac of the view (e.g. an inset covers the right part): shift the view to the right
    const shift = right.clone().multiplyScalar((dist - hd) * th * (1 - fitFrac));
    this.home.target.copy(c).add(shift); this.home.pos.copy(c).add(shift).add(d.multiplyScalar(dist));
    this.resetCamera();
  }

  resetCamera() {
    this.camera.position.copy(this.home.pos); this.controls.target.copy(this.home.target);
    this.camera.near = 0.002; this.camera.far = 20; this.camera.updateProjectionMatrix();
    this.controls.update(); this.invalidate();
  }

  private pick(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hits = this.ray.intersectObject(this.root, true).filter((h) => h.object.visible && (h.object as THREE.Mesh).isMesh
      && ((h.object as THREE.Mesh).material as THREE.Material).opacity > 0.05 && isVisibleChain(h.object));
    this.onPick?.(hits.length ? (hits[0].object as THREE.Mesh) : null);
  }

  meanFrameMs(): number { const f = this.frameTimes; return f.length ? f.reduce((a, b) => a + b, 0) / f.length : NaN; }

  dispose() {
    cancelAnimationFrame(this.raf); this.mq?.removeEventListener('change', this.onScheme);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
    });
    this.renderer.dispose();
  }
}

export function isVisibleChain(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}
