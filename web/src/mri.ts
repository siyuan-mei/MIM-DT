// MRI and segmentation inspector (real slices; reference vs automatic prediction vs error map). Bilingual.
import { el, getJSON, DATA, fmt } from './data';
import { t, anatName } from './i18n';

export class MriInspector {
  meta: any; view = 'sagittal'; idx = 0; overlay: 'none' | 'ref' | 'pred' | 'err' = 'err'; alpha = 0.55;
  private canvas = el('canvas', { class: 'mri-canvas' }) as HTMLCanvasElement;
  private ctrl = el('div', { class: 'mri-controls' });
  private info = el('div', { class: 'mri-info small' });
  private hover = el('div', { class: 'mri-hover small muted' });
  private imgs = new Map<string, HTMLImageElement>();
  private colorIdx = new Map<number, any>();
  private lastRef?: HTMLImageElement; private lastPred?: HTMLImageElement;
  constructor(readonly root: HTMLElement, readonly anatomyInfo: () => Record<string, any>) {}

  async load() {
    this.meta = await getJSON('mri/mri.json');
    for (const s of this.meta.structures) if (s.rgb) this.colorIdx.set((s.rgb[0] << 16) | (s.rgb[1] << 8) | s.rgb[2], s);
    this.canvas.addEventListener('mousemove', (e) => this.onHover(e));
    this.idx = Math.floor(this.meta.views[this.view].slices.length / 2);
    this.root.append(el('div', { class: 'mri' }, this.ctrl, el('div', { class: 'mri-stage' }, this.canvas)));
    this.renderText(); this.draw();
  }

  /** (Re)build all labelled controls in the current language without changing view/slice/overlay state. */
  renderText() {
    if (!this.meta) return;
    const tabs = el('div', { class: 'seg-tabs', role: 'tablist' }, ...['axial', 'coronal', 'sagittal'].map((v) =>
      el('button', { role: 'tab', class: v === this.view ? 'active' : '', onclick: () => { this.view = v; this.idx = Math.floor(this.meta.views[v].slices.length / 2); this.renderText(); this.draw(); } }, t(`mri.view.${v}`))));
    const n = this.meta.views[this.view].slices.length;
    const sl = el('input', { type: 'range', min: '0', max: String(n - 1), value: String(this.idx), 'aria-label': t('mri.slice'), oninput: (e: Event) => { this.idx = +(e.target as HTMLInputElement).value; this.draw(); } });
    const ov = el('select', { 'aria-label': t('mri.overlay'), onchange: (e: Event) => { this.overlay = (e.target as HTMLSelectElement).value as any; this.draw(); } },
      ...(['err', 'ref', 'pred', 'none'] as const).map((k) => el('option', { value: k, selected: k === this.overlay }, t(`mri.ov.${k}`))));
    const op = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(this.alpha), 'aria-label': t('mri.opacity'), oninput: (e: Event) => { this.alpha = +(e.target as HTMLInputElement).value; this.draw(); } });
    const legend = el('div', { class: 'legend' }, ...[['1', 'mri.agree'], ['2', 'mri.fp'], ['3', 'mri.fn'], ['4', 'mri.conf']].map(([k, key]) => el('span', { class: `lg lg-${k}` }, t(key))));
    this.hover.textContent = t('mri.hover');
    this.ctrl.replaceChildren(tabs, el('label', {}, t('mri.slice'), sl), el('label', {}, t('mri.overlay'), ov), el('label', {}, t('mri.opacity'), op), legend, this.info, this.hover);
    this.updateInfo();
  }

  private updateInfo() {
    const v = this.meta.views[this.view]; const s = v.slices[this.idx];
    this.info.textContent = t('mri.info', { view: t(`mri.view.${this.view}`), i: this.idx + 1, n: v.slices.length, pos: fmt(s.position_mm, 1) });
  }

  private img(src: string): Promise<HTMLImageElement> {
    const c = this.imgs.get(src); if (c && c.complete && c.naturalWidth) return Promise.resolve(c);
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = DATA + src; this.imgs.set(src, im); });
  }

  private async draw() {
    const v = this.meta.views[this.view]; const s = v.slices[this.idx]; const [sr, sc] = v.pixel_spacing_mm;
    const base = await this.img(s.img);
    const W = base.width, H = base.height, k = Math.min(2.2, 560 / (H * sr));
    this.canvas.width = Math.round(W * sc * k); this.canvas.height = Math.round(H * sr * k);
    const ctx = this.canvas.getContext('2d')!; ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 1; ctx.drawImage(base, 0, 0, this.canvas.width, this.canvas.height);
    if (this.overlay !== 'none') { ctx.imageSmoothingEnabled = false; const o = await this.img(s[this.overlay]); ctx.globalAlpha = this.alpha; ctx.drawImage(o, 0, 0, this.canvas.width, this.canvas.height); ctx.globalAlpha = 1; }
    this.updateInfo();
    this.lastRef = await this.img(s.ref); this.lastPred = await this.img(s.pred);
  }

  private probe(im: HTMLImageElement, fx: number, fy: number) {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d')!; x.drawImage(im, 0, 0);
    const d = x.getImageData(Math.floor(fx * im.width), Math.floor(fy * im.height), 1, 1).data;
    return d[3] ? this.colorIdx.get((d[0] << 16) | (d[1] << 8) | d[2]) : null;
  }

  private onHover(e: MouseEvent) {
    if (!this.lastRef || !this.lastPred) return;
    const r = this.canvas.getBoundingClientRect(); const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const info = this.anatomyInfo();
    const txt = (s: any) => (s ? `${anatName(s.id, s.name)}${info[s.id]?.dice !== undefined ? ` (Dice ${fmt(info[s.id].dice, 3)})` : ''}` : t('mri.bg'));
    this.hover.textContent = t('mri.hoverline', { a: txt(this.probe(this.lastRef, fx, fy)), b: txt(this.probe(this.lastPred, fx, fy)) });
  }
}
