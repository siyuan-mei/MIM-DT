// Interactive demo page (V5): an ordinary visit shows the lightweight paired movie (paired_preview.ts: no WebGL context, no Three.js,
// no GLB). The 3D viewer (Hero/Three.js) and the WebGL probe are imported only on an explicit action: the "Open interactive 3D"
// button, or a viewer deep link (?clip= / ?frame= / ?paused / ?nowebgl from Figure 2 and older links). The explorers (#x-anatomy,
// #x-lab) load when their <details> is opened.
import './site.css';
import './paired_preview.css';
import './demo.css';
import { initI18n, mountSwitch, onLang, t, setLang, getLang, registerDict } from './i18n';
import { en as hmEn, zh as hmZh } from './locales/home';
import { el, fmt, getJSON } from './data';
import { PairedPreview, metaFromFigure1 } from './paired_preview';

registerDict(hmEn, hmZh);
const $ = (id: string) => document.getElementById(id)!;
const hooks: any = { setLang, getLang, mode: 'preview' }; (window as any).__mimdt = hooks;
let build: any = null; let pair: PairedPreview | null = null; let hero: any = null;
const VIEWER_PARAMS = ['clip', 'frame', 'paused', 'nowebgl'];
const qs = () => new URLSearchParams(location.search);

function openHash() { const d = location.hash && document.querySelector(location.hash); if (d instanceof HTMLDetailsElement) { d.open = true; d.scrollIntoView(); } }
openHash(); window.addEventListener('hashchange', openHash);

function note() {
  $('hm-note').replaceChildren(t('hm.note'), ' ', el('a', { href: '../logs/#E17' }, t('hm.note.logs') + ' →'), ' · ', el('a', { href: '../#q3' }, t('hm.note.prop') + ' →'));
}
function footer() {
  const b = build ? t('foot.build', { commit: String(build.commit).slice(0, 7), time: build.build_time }) : '';
  $('foot-root').replaceChildren(el('p', { class: 'small' }, t('foot.licence')), el('p', { class: 'small muted' }, t('hm.foot.data')),
    el('p', { class: 'small muted' }, el('a', { href: '../proposal/' }, t('nav.rep')), ' · ', el('a', { href: '../logs/' }, t('nav.logs')), ' · ',
      el('a', { href: 'https://github.com/siyuan-mei/MIM-DT' }, 'GitHub'), b ? ' · ' + b : ''));
}
function lazyDetails(id: string, init: () => Promise<void>) {
  const d = $(id) as HTMLDetailsElement; let done = false;
  const go = () => { if (!d.open || done) return; done = true; init().catch((e) => d.append(el('p', { class: 'warn' }, String(e)))); };
  d.addEventListener('toggle', go); go();
}

// ------------------------------------------------------------------ preview (default entry)
async function preview() {
  const v = $('pv-video') as HTMLVideoElement;
  const [f1, ev] = await Promise.all([getJSON('figure1/figure1.json'), getJSON('evidence.json').catch(() => null)]);
  const meta = metaFromFigure1(f1, ev);
  const read = (k: number) => { $('pv-read').textContent = t('p2.read', { t: fmt(meta.time[k], 2), k, n: meta.frames - 1, q: fmt(meta.knee[k], 1), a: fmt(meta.act[k], 2) }) + (meta.excluded.includes(k) ? t('p2.qc') : '');
    hooks.preview = { ...(hooks.preview ?? {}), frame: k }; };
  const btn = () => { const b = $('pv-play') as HTMLButtonElement; const s = pair!.state; const on = s === 'playing' || s === 'loading';
    b.disabled = s === 'failed'; b.textContent = s === 'failed' ? t('p2.fail') : t(on ? 'p2.pause' : 'p2.play'); b.setAttribute('aria-pressed', String(on)); hooks.preview = { ...(hooks.preview ?? {}), state: s, userPaused: pair!.userPaused }; };
  pair = new PairedPreview(v, meta, { frame: read, state: btn }); hooks.pairObj = pair;
  read(pair.displayedFrame()); btn(); onLang(() => { read(pair!.displayedFrame()); btn(); });
  $('pv-play').onclick = () => { if (pair!.state === 'playing' || pair!.state === 'loading') pair!.pause(true); else pair!.play(true); };
  $('pv-3d').onclick = () => start3D({ clip: 'uci_cycle_active', frame: pair!.displayedFrame() });
  pair.observe($('preview').querySelector('.pv-fig')!);
  // above the fold: warm this one clip once the poster and controls can paint
  requestAnimationFrame(() => setTimeout(() => pair?.warm(), 0));
  hooks.previewReady = true;
}

// ------------------------------------------------------------------ explicit 3D (button or deep link)
async function start3D(from?: { clip: string; frame: number }) {
  pair?.pause(true);
  if (from) history.replaceState(null, '', `?clip=${from.clip}&frame=${from.frame}&paused=1${location.hash}`);   // the hero reads clip and frame from the URL
  const q = qs(); const clip = q.get('clip') ?? 'uci_cycle_active';
  hooks.mode = '3d'; $('hero').hidden = false;
  const { webglAvailable } = await import('./viewer');
  if (!webglAvailable() || q.has('nowebgl')) return fallback(clip, 'WebGL');
  $('preview').hidden = true;
  const { Hero } = await import('./hero');
  hero = new Hero($('hero-root')); hooks.hero = hero;
  try {
    await hero.load(); hooks.heroReady = true;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !q.has('paused') && !q.has('frame')) hero.play();
  } catch (e) { console.warn('3D viewer failed:', e); fallback(clip, String((e as Error)?.message ?? e)); }
}
/** a clearly identified fallback: the paired movie only stands in for the SAME clip (UCI cycle); other clips get a notice */
function fallback(clip: string, reason: string) {
  $('hero-root').hidden = true; const n = $('hero-fallback'); n.hidden = false;
  const k = Number(qs().get('frame') ?? NaN);
  if (/^uci_cycle_(active|passive)$/.test(clip)) {
    $('preview').hidden = false;
    const go = async () => { if (!pair) await preview(); const f = Number.isFinite(k) ? k : pair!.meta.peak; pair!.pause(true); if (Number.isFinite(k)) pair!.seekFrame(f);
      n.textContent = reason === 'WebGL' ? t('dm.fb.pair', { k: f }) : `${t('dm.fb.err', { r: reason })} ${t('dm.fb.pair', { k: f })}`; };
    go(); onLang(() => { const f = pair ? pair.displayedFrame() : k; n.textContent = reason === 'WebGL' ? t('dm.fb.pair', { k: f }) : `${t('dm.fb.err', { r: reason })} ${t('dm.fb.pair', { k: f })}`; });
  } else {
    $('preview').hidden = true;
    const say = () => { n.textContent = reason === 'WebGL' ? t('dm.fb.none', { c: clip }) : `${t('dm.fb.err', { r: reason })} ${t('dm.fb.none', { c: clip })}`; };
    say(); onLang(say);
  }
  hooks.fallback = reason; hooks.fallbackClip = clip;
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  note(); onLang(note);
  try { build = await getJSON('build-info.json'); } catch { build = null; }
  footer(); onLang(footer);
  lazyDetails('x-anatomy', async () => { const { Twin } = await import('./twin'); const tw = new Twin($('twin-root'), { signalsRoot: $('twin-signals') }); hooks.twin = tw; await tw.load(); hooks.twinReady = true; });
  lazyDetails('x-lab', async () => { const { Lab } = await import('./lab'); const lab = new Lab($('lab-root')); hooks.lab = lab; await lab.load(); hooks.labReady = true; });
  if (VIEWER_PARAMS.some((p) => qs().has(p))) await start3D(); else await preview();
  hooks.ready = true;
}
main();
