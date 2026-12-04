// Shared e2e helpers (not a spec file).
import { Page } from '@playwright/test';
/** method graph geometry after fonts/images: smallest label and title in screen CSS px, text outside its node, node overlaps, routed edges */
export const methodGeometry = (page: Page, sel = '#method') => page.evaluate(async (sel) => {
  await (document as any).fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const root = document.querySelector(sel)!; const vis = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const px = (e: Element) => parseFloat(getComputedStyle(e).fontSize);
  const labels = [...root.querySelectorAll('[data-mf-label]')].filter(vis), titles = [...root.querySelectorAll('[data-mf-title]')].filter(vis);
  const over: string[] = [];
  root.querySelectorAll<HTMLElement>('[data-mf]').forEach((n) => { const R = n.getBoundingClientRect();
    n.querySelectorAll('[data-mf-label],[data-mf-title],img,svg').forEach((t) => { const b = t.getBoundingClientRect(); if (!b.width) return;
      // text: every line box (Range rects) must lie inside the node, 1 px antialiasing tolerance
      const rects = t instanceof HTMLElement && !(t instanceof HTMLImageElement) ? (() => { const r = document.createRange(); r.selectNodeContents(t); return [...r.getClientRects()]; })() : [b];
      for (const q of rects) { const d = Math.max(R.left - q.left, q.right - R.right, R.top - q.top, q.bottom - R.bottom); if (d > 1) over.push(`${n.dataset.mf}:${(t.textContent || t.tagName).slice(0, 24)}:${d.toFixed(1)}`); } }); });
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-mf]')].map((n) => ({ id: n.dataset.mf!, r: n.getBoundingClientRect() }));
  const overlaps: string[] = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) { const a = nodes[i].r, b = nodes[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push(`${nodes[i].id}/${nodes[j].id}`); }
  // connector segments must not pass through a node other than their own endpoints (sampled along each path)
  const wires = [...root.querySelectorAll<SVGPathElement>('.mf-wires path.mf-e')]; const host = root.querySelector('.mf')!.getBoundingClientRect(); const cross: string[] = [];
  for (const w of wires) { const L = w.getTotalLength(); const hits = new Set<string>();
    for (let s = 6; s < L - 6; s += 4) { const p = w.getPointAtLength(s); const x = host.left + p.x, y = host.top + p.y;
      for (const n of nodes) if (x > n.r.left + 2 && x < n.r.right - 2 && y > n.r.top + 2 && y < n.r.bottom - 2) hits.add(n.id); }
    if (hits.size > 2) cross.push([...hits].join('+')); }
  return { nLabels: labels.length, minLabel: Math.min(...labels.map(px)), minTitle: Math.min(...titles.map(px)), over, overlaps, routed: wires.length, cross,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}, sel);
