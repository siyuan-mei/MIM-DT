# Web demo (V2)

Public: https://siyuan-mei.github.io/MIM-DT/ — built, tested (vitest, Playwright e2e) and deployed by `.github/workflows/deploy-pages.yml`
on every push to `main` (screenshots uploaded as the `e2e-screenshots` artifact).

## Structure (three layers, English / 简体中文)
| Page | Entry | Source | Content |
|---|---|---|---|
| Product demo | `/` | `web/index.html`, `src/home.ts` | 0 final system demonstration (teaser + interactive twin `src/twin.ts`) · 1 anatomy (RQ1, MRI inspector `src/mri.ts`) · 2 fusion & motion (RQ2, signal charts) · 3 deformation (RQ3, lab `src/lab.ts`) · 4 validation & generalization · 5 project management |
| Research proposal | `/proposal/` | `src/proposal.ts`, `src/proposal_content.ts` | r0–r8: summary, architecture, multimodal processing, reconstruction & deformation equations, model selection, datasets & experiments, metrics/risks, 12-week PoC, verifiable engineering |
| Technical documentation | `/docs/` | `src/docs.ts` | document list, traceability (result → code → data → output → doc), status, quantitative tables, reproducibility |
| (legacy) | `/report.html`, `/#validation` … | | redirects to `docs/` / new section anchors |

- **Data:** every number comes from `demo-data/facts.json`, `manifest.json` (`scripts/12_export_manifest.py`) and
  `planning.json` (`scripts/15_project_planning.py`); nothing is typed in by hand. Asset provenance: `docs/data_provenance.md`.
- **Evidence classes** (badges): Implemented and evaluated · Implemented, not independently validated · Blocked by missing conditions · Planned.
- **i18n:** `src/i18n.ts` + `src/locales/{en,en2,zh,zh2}.ts` (key parity tested). Language switch re-renders text only:
  camera, sequence, time, selection, tab, labels, lab state are unchanged (asserted in e2e). Choice persists across pages
  (`localStorage` key `mimdt.lang`, default English; the browser locale is not used).

## Offline package
Download `MIM-DT-demo-offline.tar.gz` from release [v1.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v1.0.0-poc), then
```bash
tar -xzf MIM-DT-demo-offline.tar.gz && cd MIM-DT-demo
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000/
```
(Opening `index.html` via `file://` does not work because browsers block `fetch` of local files.)

## Development
```bash
cd web && npm ci && npm run dev        # http://localhost:5173
npm run build && npm run preview       # production build (+ asset check)
npx vitest run                          # data-contract tests
npx playwright test                     # headless e2e (needs `npx playwright install chromium`)
```
Assets in `web/public/demo-data/` are produced by `scripts/06, 11, 12, 13, 14, 15` from the scientific outputs.

## What the browser computes
Rendering, camera, visibility, rigid node transforms (bones), vertex updates from precomputed int16/float32 frames,
SVG charts. No inference, no FEM. Knee/activation controls snap to computed states.

## Tests (Slurm job 1533116, `scripts/web_test_job.sh`)
- `vitest` 8/8 data-contract tests: EN/ZH key parity and placeholders, proposal r0–r8, facts, planning dependencies,
  per-muscle motion data, EMG bounds, binary sizes, teaser panels.
- Playwright 3/3 e2e:
  1. All six landing sections; twin selection/tabs/labels; UCI motion and scrubbing; switching EN→中文→EN leaves the
     twin snapshot (camera, sequence, time, selection, tab, labels) unchanged; lab FEM mode; no missing i18n keys;
     no console errors or failed requests.
  2. Proposal and docs pages in both languages; language persists across pages; `report.html` and legacy-anchor
     redirects.
  3. Layouts at 1366 px and 390 px with no horizontal overflow.
- Screenshots: `results/figures/web_screenshots_v2/` (inspected manually).

## Measured (`results/metrics/web_perf.json`)
- 9.9 MB transferred for the full landing page; DOMContentLoaded 134 ms (local preview server); twin interactive
  after 476 ms; JS heap 18.4 MB; playback 17 fps.
- Initial scene 161 k triangles; the predicted anatomy is loaded lazily.
- Test environment: headless Chromium 131 (Playwright 1.49.1) with SwiftShader **software** WebGL on a Helma CPU
  node. The 17 fps reflects CPU rasterization. **No integrated-GPU laptop was available, so frame rates on such
  hardware were not measured.**
