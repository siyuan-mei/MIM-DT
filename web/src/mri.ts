// Section C — MRI and segmentation inspector (real slices; reference vs automatic prediction vs error map).
import { el, getJSON, DATA, fmt } from './data';

export class MriInspector {
  meta: any; view = 'sagittal'; idx = 0; overlay: 'none' | 'ref' | 'pred' | 'err' = 'err'; alpha = 0.55;
  private canvas = el('canvas', { class: 'mri-canvas', 'aria-label': 'MRI slice' }) as HTMLCanvasElement;
  private info = el('div', { class: 'mri-info' });
  private hover = el('div', { class: 'mri-hover muted' }, 'Hover over the image to identify structures.');
  private slider = el('input', { type: 'range', min: '0', max: '0', value: '0', 'aria-label': 'Slice' }) as HTMLInputElement;
  private imgs = new Map<string, HTMLImageElement>();
  private colorIdx = new Map<number, any>();
  constructor(readonly root: HTMLElement, readonly anatomyInfo: () => Record<string, any>) {}

  async load() {
    this.meta = await getJSON('mri/mri.json');
    for (const s of this.meta.structures) if (s.rgb) this.colorIdx.set((s.rgb[0] << 16) | (s.rgb[1] << 8) | s.rgb[2], s);
    const viewSel = el('div', { class: 'seg-tabs', role: 'tablist' });
    for (const v of ['axial', 'coronal', 'sagittal']) {
      const b = el('button', { role: 'tab', class: v === this.view ? 'active' : '', onclick: () => { this.view = v; this.idx = Math.floor(this.meta.views[v].slices.length / 2);
        viewSel.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); this.sync(); } }, v);
      viewSel.append(b);
    }
    const ov = el('select', { 'aria-label': 'Overlay' }, el('option', { value: 'err' }, 'Error map (prediction vs reference)'),
      el('option', { value: 'ref' }, 'Published reference annotation'), el('option', { value: 'pred' }, 'Automatic prediction (MuscleMap v1.4)'),
      el('option', { value: 'none' }, 'MRI only')) as HTMLSelectElement;
    ov.onchange = () => { this.overlay = ov.value as any; this.draw(); };
    const op = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(this.alpha), 'aria-label': 'Overlay opacity' }) as HTMLInputElement;
    op.oninput = () => { this.alpha = +op.value; this.draw(); };
    this.slider.oninput = () => { this.idx = +this.slider.value; this.draw(); };
    const legend = el('div', { class: 'legend' }, ...Object.entries(this.meta.error_legend).map(([k, v]) =>
      el('span', { class: `lg lg-${k}` }, v as string)));
    this.canvas.addEventListener('mousemove', (e) => this.onHover(e));
    this.root.append(el('div', { class: 'mri' }, el('div', { class: 'mri-controls' }, viewSel, el('label', {}, 'Slice ', this.slider), el('label', {}, 'Overlay ', ov),
      el('label', {}, 'Opacity ', op), legend, this.info, this.hover), el('div', { class: 'mri-stage' }, this.canvas)));
    this.idx = Math.floor(this.meta.views[this.view].slices.length / 2);
    this.sync();
  }

  private sync() { const n = this.meta.views[this.view].slices.length; this.slider.max = String(n - 1); this.slider.value = String(this.idx); this.draw(); }

  private img(src: string): Promise<HTMLImageElement> {
    const c = this.imgs.get(src); if (c && c.complete) return Promise.resolve(c);
    return new Promise((res, rej) => { const im = c ?? new Image(); im.onload = () => res(im); im.onerror = rej; im.src = DATA + src; this.imgs.set(src, im); });
  }

  private async draw() {
    const v = this.meta.views[this.view]; const s = v.slices[this.idx]; const [sr, sc] = v.pixel_spacing_mm;
    const base = await this.img(s.img);
    const W = base.width, H = base.height, scale = Math.min(1, 900 / (H * sr));
    this.canvas.width = Math.round(W * sc * scale * 1.6); this.canvas.height = Math.round(H * sr * scale * 1.6);
    const ctx = this.canvas.getContext('2d')!; ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1; ctx.drawImage(base, 0, 0, this.canvas.width, this.canvas.height);
    if (this.overlay !== 'none') { const o = await this.img(s[this.overlay]); ctx.globalAlpha = this.alpha; ctx.drawImage(o, 0, 0, this.canvas.width, this.canvas.height); ctx.globalAlpha = 1; }
    this.info.textContent = `${this.view} slice ${this.idx + 1}/${v.slices.length} · position ${fmt(s.position_mm, 1)} mm (LPS) · ${v.orientation}`;
    this.lastOverlay = await this.img(s.ref); this.lastPred = await this.img(s.pred);
  }
  private lastOverlay?: HTMLImageElement; private lastPred?: HTMLImageElement;

  private probe(im: HTMLImageElement, fx: number, fy: number) {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d')!; x.drawImage(im, 0, 0);
    const d = x.getImageData(Math.floor(fx * im.width), Math.floor(fy * im.height), 1, 1).data;
    return d[3] ? this.colorIdx.get((d[0] << 16) | (d[1] << 8) | d[2]) : null;
  }

  private onHover(e: MouseEvent) {
    if (!this.lastOverlay || !this.lastPred) return;
    const r = this.canvas.getBoundingClientRect(); const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const a = this.probe(this.lastOverlay, fx, fy), b = this.probe(this.lastPred, fx, fy);
    const info = this.anatomyInfo();
    const txt = (s: any) => (s ? `${s.name}${info[s.id]?.dice !== undefined ? ` (Dice ${fmt(info[s.id].dice, 3)})` : ''}` : 'background');
    this.hover.textContent = `Reference: ${txt(a)} · Prediction: ${txt(b)}`;
  }
}
