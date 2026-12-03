// Data access: every path is relative to demo-data/ so the build works under /MIM-DT/ and from file servers.
// Pages in sub-folders (proposal/, docs/) declare <meta name="mimdt-root" content="../"> so that all data paths stay
// relative (GitHub Pages project subpath /MIM-DT/ and any local static server).
export const ROOT_PATH = (document.querySelector('meta[name="mimdt-root"]') as HTMLMetaElement | null)?.content ?? './';
export const DATA = ROOT_PATH + 'demo-data/';

export async function getJSON<T = any>(path: string): Promise<T> {
  const r = await fetch(DATA + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export async function getBin(path: string): Promise<ArrayBuffer> {
  const r = await fetch(DATA + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.arrayBuffer();
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined) e.append(c instanceof Node ? c : document.createTextNode(c));
  return e;
}

export const fmt = (x: unknown, d = 2) => (typeof x === 'number' && isFinite(x) ? x.toFixed(d) : '—');

/** Decode int16-quantized displacement frames: Float32Array per frame (positions = V0 + q*scale). */
export function decodeFrames(buf: ArrayBuffer, nVert: number, scale: number): Int16Array[] {
  const all = new Int16Array(buf);
  const per = nVert * 3, n = Math.floor(all.length / per);
  const out: Int16Array[] = [];
  for (let i = 0; i < n; i++) out.push(all.subarray(i * per, (i + 1) * per));
  void scale;
  return out;
}

export function provenanceBadge(p: string | string[]): HTMLElement {
  const arr = Array.isArray(p) ? p : [p];
  const span = el('span', { class: 'badges' });
  for (const x of arr) span.append(el('span', { class: `badge prov-${x}` }, x.replace(/_/g, ' ')));
  return span;
}
