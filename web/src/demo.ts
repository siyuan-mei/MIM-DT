// Interactive demo page (V4): the V3 hero viewer (exact FEM frames) + anatomy explorer + historical FEM-state lab.
// Reached from the research page (Figure 1 'Open interactive 3D', Interactive Demo link) with ?clip=&frame=.
import './site.css';
import './demo.css';
import { initI18n, mountSwitch, onLang, t, setLang, getLang, registerDict } from './i18n';
import { en as hmEn, zh as hmZh } from './locales/home';
import { el, getJSON } from './data';
import { webglAvailable } from './viewer';
import { Hero } from './hero';

registerDict(hmEn, hmZh);
const $ = (id: string) => document.getElementById(id)!;
const hooks: any = { setLang, getLang }; (window as any).__mimdt = hooks;
let build: any = null; let hero: Hero | null = null;

function openHash() { const d = location.hash && document.querySelector(location.hash); if (d instanceof HTMLDetailsElement) { d.open = true; d.scrollIntoView(); } }
openHash(); window.addEventListener('hashchange', openHash);

function note() {
  $('hm-note').replaceChildren(t('hm.note'), ' ', el('a', { href: '../logs/#E17' }, t('hm.note.logs') + ' →'), ' · ',
    el('a', { href: '../#q3' }, t('hm.note.prop') + ' →'));
}

function footer() {
  const b = build ? t('foot.build', { commit: String(build.commit).slice(0, 7), time: build.build_time }) : '';
  $('foot-root').replaceChildren(el('p', { class: 'small' }, t('foot.licence')), el('p', { class: 'small muted' }, t('hm.foot.data')),
    el('p', { class: 'small muted' }, el('a', { href: '../proposal/' }, t('nav.rep')), ' · ', el('a', { href: '../logs/' }, t('nav.logs')), ' · ',
      el('a', { href: 'https://github.com/siyuan-mei/MIM-DT' }, 'GitHub'), b ? ' · ' + b : ''));
}

function fallback(reason: string) {
  const f = $('hero-fallback'); f.hidden = false; $('hero-root').hidden = true;
  $('hero-fallback-cap').textContent = t('hm.fallback', { reason });
  const v = $('hero-video') as HTMLVideoElement;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) v.play().catch(() => { /* autoplay blocked: poster + controls remain */ });
  hooks.fallback = reason;
}

/** advanced tools are created only when their <details> is opened (kept intact, off the first screen) */
function lazyDetails(id: string, init: () => Promise<void>) {
  const d = $(id) as HTMLDetailsElement; let done = false;
  const go = () => { if (!d.open || done) return; done = true; init().catch((e) => d.append(el('p', { class: 'warn' }, String(e)))); };
  d.addEventListener('toggle', go); go();
}

async function main() {
  mountSwitch($('lang-switch')); initI18n();
  note(); onLang(note);
  try { build = await getJSON('build-info.json'); } catch { build = null; }
  footer(); onLang(footer);
  lazyDetails('x-anatomy', async () => {
    const { Twin } = await import('./twin'); const tw = new Twin($('twin-root'), { signalsRoot: $('twin-signals') }); hooks.twin = tw; await tw.load(); hooks.twinReady = true;
  });
  lazyDetails('x-lab', async () => { const { Lab } = await import('./lab'); const lab = new Lab($('lab-root')); hooks.lab = lab; await lab.load(); hooks.labReady = true; });
  if (!webglAvailable() || new URLSearchParams(location.search).has('nowebgl')) { fallback('WebGL'); return; }
  hero = new Hero($('hero-root')); hooks.hero = hero;
  try {
    await hero.load(); hooks.heroReady = true;
    const q = new URLSearchParams(location.search);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !q.has('paused') && !q.has('frame')) hero.play();   // a handed-over frame is shown still
  } catch (e) { console.warn('hero failed, using video fallback:', e); fallback(String((e as Error)?.message ?? e)); }
}

main();
