// Minimal dependency-free SVG line chart with a movable time cursor.
const NS = 'http://www.w3.org/2000/svg';

export interface Series { t: ArrayLike<number>; y: ArrayLike<number>; color: string; label: string; width?: number }

export class LineChart {
  readonly svg: SVGSVGElement;
  private cursor: SVGLineElement;
  private x0 = 0; private x1 = 1; private w = 600; private h = 140; private pad = { l: 46, r: 10, t: 10, b: 22 };
  constructor(parent: HTMLElement, series: Series[], opts: { yLabel?: string; yRange?: [number, number]; height?: number } = {}) {
    this.h = opts.height ?? 140;
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`); this.svg.setAttribute('class', 'chart');
    this.svg.setAttribute('preserveAspectRatio', 'none');
    parent.appendChild(this.svg);
    const all = series.flatMap((s) => Array.from(s.t));
    this.x0 = Math.min(...all); this.x1 = Math.max(...all);
    let [y0, y1] = opts.yRange ?? [Math.min(...series.flatMap((s) => Array.from(s.y))), Math.max(...series.flatMap((s) => Array.from(s.y)))];
    if (y1 - y0 < 1e-9) { y1 = y0 + 1; }
    const X = (t: number) => this.pad.l + ((t - this.x0) / (this.x1 - this.x0 || 1)) * (this.w - this.pad.l - this.pad.r);
    const Y = (v: number) => this.h - this.pad.b - ((v - y0) / (y1 - y0)) * (this.h - this.pad.t - this.pad.b);
    const g = (tag: string, a: Record<string, string>) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); this.svg.appendChild(e); return e; };
    g('rect', { x: String(this.pad.l), y: String(this.pad.t), width: String(this.w - this.pad.l - this.pad.r), height: String(this.h - this.pad.t - this.pad.b), class: 'chart-bg' });
    for (const v of [y0, (y0 + y1) / 2, y1]) {
      g('line', { x1: String(this.pad.l), x2: String(this.w - this.pad.r), y1: String(Y(v)), y2: String(Y(v)), class: 'chart-grid' });
      const tx = g('text', { x: String(this.pad.l - 4), y: String(Y(v) + 3), class: 'chart-tick', 'text-anchor': 'end' }); tx.textContent = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2);
    }
    const tl = g('text', { x: String(this.w - this.pad.r), y: String(this.h - 6), class: 'chart-tick', 'text-anchor': 'end' }); tl.textContent = `${this.x1.toFixed(1)} s`;
    if (opts.yLabel) { const yl = g('text', { x: '4', y: '12', class: 'chart-label' }); yl.textContent = opts.yLabel; }
    series.forEach((s, k) => {
      const n = s.t.length, step = Math.max(1, Math.floor(n / 1200));
      let d = '';
      for (let i = 0; i < n; i += step) d += (i ? 'L' : 'M') + X(s.t[i]).toFixed(1) + ',' + Y(s.y[i]).toFixed(1);
      g('path', { d, style: `stroke:${s.color}`, fill: 'none', 'stroke-width': String(s.width ?? 1.4), 'vector-effect': 'non-scaling-stroke' });   // style: series colours may be CSS tokens (light/dark)
      const lt = g('text', { x: String(this.pad.l + 6 + k * 150), y: String(this.pad.t + 12), class: 'chart-legend', style: `fill:${s.color}` }); lt.textContent = s.label;
    });
    this.cursor = g('line', { y1: String(this.pad.t), y2: String(this.h - this.pad.b), class: 'chart-cursor' }) as SVGLineElement;
    this.setCursor(this.x0);
    (this as any)._X = X;
  }
  setCursor(t: number) { const x = (this as any)._X ? (this as any)._X(t) : 0; this.cursor.setAttribute('x1', String(x)); this.cursor.setAttribute('x2', String(x)); }
}
