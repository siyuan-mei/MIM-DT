// Internationalization: maintained dictionaries (no external API), instant switching without reload.
// DOM binding: data-i18n (text), data-i18n-html (trusted markup from our own dictionaries), data-i18n-title,
// data-i18n-aria, data-i18n-placeholder. Dynamic components subscribe with onLang() and re-render text only,
// so 3-D state, timeline position and selections are preserved.
import { en } from './locales/en';
import { zh as zh1 } from './locales/zh';
import { en2 } from './locales/en2';
import { zh2 } from './locales/zh2';
const zh = { ...zh1, ...zh2 };

export type Lang = 'en' | 'zh';
const enAll = { ...en, ...en2 };
const DICTS: Record<Lang, Record<string, string>> = { en: enAll, zh };
const KEY = 'mimdt.lang';
const listeners = new Set<() => void>();
const before = new Set<() => void>();
export const missingKeys = new Set<string>();
(window as any).__mimdtMissingI18n = missingKeys;

function initial(): Lang {
  try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'zh') return v; } catch { /* storage unavailable */ }
  return 'en';   // English is the default; the browser locale is deliberately not used to infer anything about the user
}
let lang: Lang = initial();

export const getLang = () => lang;

export function t(key: string, vars?: Record<string, string | number>): string {
  let s = DICTS[lang][key];
  if (s === undefined) {
    s = enAll[key];
    if (lang !== 'en' || s === undefined) missingKeys.add(`${lang}:${key}`);
    if (s === undefined) return key;
  }
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Anatomical name: standard Chinese terminology where available, otherwise the English name from the data. */
export function anatName(id: string, fallback: string): string {
  const k = `anat.${id}`;
  return (lang === 'zh' && zh[k]) ? zh[k] : fallback;
}

export function applyDom(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n!); });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((e) => { e.innerHTML = t(e.dataset.i18nHtml!); });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((e) => { e.title = t(e.dataset.i18nTitle!); });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((e) => { e.setAttribute('aria-label', t(e.dataset.i18nAria!)); });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((e) => { e.placeholder = t(e.dataset.i18nPlaceholder!); });
}

export function setLang(l: Lang) {
  before.forEach((f) => f());           // e.g. remember the reading position before text lengths change
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.lang = l;
  applyDom();
  listeners.forEach((f) => f());
}

export function onLang(f: () => void) { listeners.add(f); return () => listeners.delete(f); }
export function onBeforeLang(f: () => void) { before.add(f); return () => before.delete(f); }

export function mountSwitch(el: HTMLElement) {
  const mk = (l: Lang, label: string) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.className = 'lang-btn'; b.dataset.lang = l;
    b.setAttribute('aria-pressed', String(lang === l));
    b.onclick = () => setLang(l);
    return b;
  };
  el.replaceChildren(mk('en', 'EN'), mk('zh', '中文'));
  onLang(() => el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang))));
}

export function initI18n() { setLang(lang); }

/** Page modules register their own dictionaries (e.g. locales/proposal.ts, locales/logs.ts) so pages can be
 *  developed independently; keys must be unique across modules (checked by the unit test). */
export function registerDict(enD: Record<string, string>, zhD: Record<string, string>) {
  Object.assign(enAll, enD); Object.assign(DICTS.en, enD); Object.assign(DICTS.zh, zhD); Object.assign(zh, zhD);
}
