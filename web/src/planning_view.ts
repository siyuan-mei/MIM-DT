// Planning views (Gantt, work-package table, people/compute/budget) shared by the homepage (section 5) and the report.
// Data: web/public/demo-data/planning.json (scripts/15_project_planning.py). Planning assumptions, not measured costs.
import { t } from './i18n';
import { el, fmt } from './data';
import { ROLE_KEYS } from './locales/proposal';

// ---------------------------------------------------------------- plan
export function gantt(P: any): HTMLElement {
  const d = el('div', { class: 'gantt pp-gantt' }); if (!P?.poc) { d.append(el('p', { class: 'muted' }, t('pp.b.na'))); return d; }
  const poc = P.poc; const W = 1060, lab = 380, wk = poc.weeks, sx = (W - lab - 30) / wk, rh = 28; const cp = new Set(poc.critical_path);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const g = [`<svg viewBox="0 0 ${W} ${poc.wps.length * rh + 44}" role="img" aria-label="${esc(t('pp.plan.wp'))}">`];
  for (let w = 0; w <= wk; w += 2) g.push(`<line x1="${lab + w * sx}" x2="${lab + w * sx}" y1="0" y2="${poc.wps.length * rh}" class="gl"/><text x="${lab + w * sx}" y="${poc.wps.length * rh + 16}" class="gt" text-anchor="middle">${t('pp.g.w')}${w}</text>`);
  poc.wps.forEach((w: any, i: number) => {
    const title = t(`pp.poc.${w[0]}.t`); const short = title.length > 46 ? title.slice(0, 45) + '…' : title;
    g.push(`<text x="0" y="${i * rh + 18}" class="gn"><title>${esc(title)}</title>${w[0]} · ${esc(short)}</text>`);
    g.push(`<rect x="${lab + (w[3] - 1) * sx}" y="${i * rh + 6}" width="${(w[4] - w[3] + 1) * sx}" height="${rh - 12}" rx="3" class="${cp.has(w[0]) ? 'gb cp' : 'gb'}${w[7] && /ethics|approval/i.test(w[7]) ? ' ext' : ''}"/>`);
  });
  g.push(`<rect x="${lab}" y="${poc.wps.length * rh + 28}" width="12" height="9" class="gb cp"/><text x="${lab + 16}" y="${poc.wps.length * rh + 36}" class="gt">${esc(t('pp.g.cp'))}</text>`);
  g.push(`<rect x="${lab + 130}" y="${poc.wps.length * rh + 28}" width="12" height="9" class="gb ext"/><text x="${lab + 146}" y="${poc.wps.length * rh + 36}" class="gt">${esc(t('pp.g.ext'))}</text>`);
  g.push('</svg>'); d.innerHTML = g.join(''); return d;
}

export function planTable(P: any): HTMLElement {
  if (!P?.poc) return el('p', { class: 'muted' }, t('pp.b.na'));
  const h = ['wp', 'weeks', 'out', 'acc', 'dep', 'rec'].map((k) => el('th', {}, t(`pp.plan.${k}`)));
  const rows = P.poc.wps.map((w: any) => el('tr', {}, el('td', {}, el('b', {}, w[0]), ' ', t(`pp.poc.${w[0]}.t`)), el('td', {}, `${w[3]}–${w[4]}`),
    el('td', {}, t(`pp.poc.${w[0]}.out`)), el('td', {}, t(`pp.poc.${w[0]}.acc`)),
    el('td', {}, [w[2].length ? w[2].join(', ') : '', t(`pp.poc.${w[0]}.dep`)].filter((x: string) => x && x !== '—').join(' · ') || '—'),
    el('td', {}, t(`pp.poc.${w[0]}.rec`))));
  return el('div', { class: 'table-wrap', id: 'plan-table' }, el('table', { class: 'data pp-plan' }, el('thead', {}, el('tr', {}, ...h)), el('tbody', {}, ...rows)));
}

export function budget(P: any): HTMLElement {
  const d = el('div', { id: 'budget-tables', class: 'pp-budget' });
  if (!P?.poc) { d.append(el('p', { class: 'muted' }, t('pp.b.na'))); return d; }
  const poc = P.poc; const k = (x: number) => `${fmt(x / 1000, 0)}k`;
  const roles = Object.entries(poc.person_weeks as Record<string, number>).map(([r, v]) => {
    const i = ROLE_KEYS.indexOf(r); return el('tr', {}, el('td', {}, i >= 0 ? t(`pp.b.r${i}`) : r), el('td', {}, fmt(v, 1)));
  });
  const people = el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, t('pp.b.role')), el('th', {}, t('pp.b.pw')))),
    el('tbody', {}, ...roles, el('tr', {}, el('td', {}, el('b', {}, t('pp.b.total'))), el('td', {}, el('b', {}, fmt(poc.person_weeks_total, 1))))));
  const c = poc.compute;
  const comp = el('table', { class: 'data' }, el('tbody', {},
    el('tr', {}, el('td', {}, t('pp.b.cpu')), el('td', {}, fmt(c.cpu_core_h_fem_states, 0))),
    el('tr', {}, el('td', {}, t('pp.b.gpu')), el('td', {}, fmt(c.gpu_h_segmentation_and_optional_tests, 0))),
    el('tr', {}, el('td', {}, t('pp.b.storage')), el('td', {}, fmt(c.storage_TB, 1)))));
  const b = poc.budget_EUR; const lv = ['low', 'expected', 'high'];
  const direct = (x: any) => x.pilot_acquisition_direct + x.annotation_expert_direct + x.compute_direct;
  const row = (label: string, f: (x: any) => number, strong = false) => el('tr', {}, el('td', {}, strong ? el('b', {}, label) : label), ...lv.map((l) => el('td', {}, strong ? el('b', {}, k(f(b[l]))) : k(f(b[l])))));
  const cost = el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, t('pp.b.cat')), el('th', {}, t('pp.b.low')), el('th', {}, t('pp.b.exp')), el('th', {}, t('pp.b.high')))),
    el('tbody', {}, row(t('pp.b.personnel'), (x) => x.personnel_internal), row(t('pp.b.direct'), direct), row(t('pp.b.cont'), (x) => x.contingency_15pct), row(t('pp.b.sum'), (x) => x.total, true)));
  const r = P.assumptions?.rates_EUR ?? {}; const rng = (a?: number[]) => (a ? `${fmt(a[0], a[0] < 1 ? 2 : 0)}–${fmt(a[2], a[2] < 1 ? 2 : 0)}` : '—');
  d.append(el('div', { class: 'pp-bgrid' },
    el('div', {}, el('h4', {}, t('pp.b.people')), el('div', { class: 'table-wrap' }, people)),
    el('div', {}, el('h4', {}, t('pp.b.compute')), el('div', { class: 'table-wrap' }, comp), el('h4', {}, t('pp.b.cost')), el('div', { class: 'table-wrap' }, cost))),
  el('p', { class: 'small muted' }, t('pp.b.assume', { mri: rng(r.mri_exam), lab: rng(r.lab_session), exp: rng(r.expert_hour), fte: rng(r.researcher_FTE_month), cpu: rng(r.cpu_core_hour) })));
  return d;
}

