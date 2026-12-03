# Web demo (V2)

Public: https://siyuan-mei.github.io/MIM-DT/ — built, tested (vitest, Playwright e2e) and deployed by `.github/workflows/deploy-pages.yml`
on every push to `main` (screenshots uploaded as the `e2e-screenshots` artifact).

## Structure (English / 简体中文)
| Page | Entry | Source | Content |
|---|---|---|---|
| Home | `/` | `web/index.html`, `src/home.ts`, `src/hero.ts`, `src/locales/home.ts` | one hero result: whole limb (bones rigid from the clip's per-frame body transforms) + VL from exact FEM frames, synchronized femur-fixed inset, q(t)/a(t) strip, play/scrub/rotate, active ↔ activation-off switch, squat clip; options on demand (rigid reference, rigid context muscles, displacement colour at 1×); poster + MP4 fallback; anatomy explorer (`twin.ts`) and FEM-state lab (`lab.ts`) lazily on demand |
| Research Proposal | `/proposal/` | `src/proposal.ts`, `src/proposal_content.ts`, `src/locales/proposal.ts` | Q1–Q4, D1–D7, crosswalk, architecture, plan, budget |
| Exp Logs | `/logs/` | `src/logs.ts`, `docs/exp_logs.json` → `scripts/17_export_exp_logs.py` | experiment archive E01–E22, traceability, reproducibility |
| (legacy) | `/docs/`, `/report.html`, `/#s1`…`/#s5`, `/#validation` … | `src/home.legacy.ts` | redirects to Exp Logs / proposal anchors |

- **Clips** (`demo-data/clips/`): exported by `scripts/18_fem_trajectory_analysis.py --clips configs/clips.json` from driven ArtiSynth runs
  (`VLFemTrajectory`, `scripts/08g_fem_trajectory_runs.sh`). VL surface frames are int16 displacements from `V0_femur_frame` (decode
  tolerance stored per clip); the bone transform is applied exactly once in the browser: `world = Δ_femur(t) · femRef · x_femurFrame(t)`.
- **Video fallback**: `scripts/web_capture_video.sh` renders the hero frame by frame in headless Chromium (same assets, same camera) and
  encodes H.264 (`clips/hero.mp4`, `clips/hero_poster.jpg`). Used without WebGL (`?nowebgl` forces it), when an asset fails, and as poster.
- **i18n:** `src/i18n.ts` + page dictionaries registered with `registerDict` (key parity tested). Language switch re-renders text only.

## Offline package
Download `MIM-DT-demo-offline.tar.gz` from release [v3.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v3.0.0-poc)
(the V1 site remains in [v1.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v1.0.0-poc)), check it against the `.sha256` asset, then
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
