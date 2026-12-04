# Web demo (V5)

Public: https://siyuan-mei.github.io/MIM-DT/. On every push to `main`, `.github/workflows/deploy-pages.yml` builds, tests (vitest, Playwright e2e) and deploys it. Screenshots are uploaded as the `e2e-screenshots` artifact.

## Structure (English / 简体中文)
| Page | Entry | Source | Content |
|---|---|---|---|
| Home (research page) | `/` | `web/index.html`, `src/home.ts`, `src/home.css`, `src/method_fig.ts`, `src/locales/home.ts` | Title block and resources (report first). **Figure 1** method graph (Q1–Q4 topic groups; HTML nodes, connectors routed from measured boxes; wide/stacked/narrow by the figure's own width; static markup injected at build by `vite.config.ts`). **Figure 2** paired active vs activation-off at frame 42 (question, one-line interpretation, one result with units; matched femur-fixed views on a neutral figure plate, difference map, section, trace, paired video). **Q1** MRI slice with expert / automatic / disagreement overlays, pick by per-pixel label identity (`mri/*_lab.png`). **Q2** knee angle, EMG and activation on one clock. **Q3** Table 1 (effects vs numerical sensitivity), model settings behind a disclosure. **Q4** evaluation matrix (quality gate incl. the marginal frame-42 re-run, E30 boundary row) and the J trace. Project management, glossary. No GLB or FEM binary before 3D is opened. |
| Interactive demo | `/demo/` | `web/demo/index.html`, `src/demo.ts`, `src/paired_preview.ts`, `src/hero.ts`, `src/viewer.ts` | Default entry: the paired movie (play/pause, 'Open interactive 3D'); on request or deep link: the V3 3D viewer (exact FEM frames, femur-fixed inset, clip switch, options); the anatomy explorer (`twin.ts`) and historical FEM-state lab (`lab.ts`) load on demand. `?clip=<id>&frame=<n>` opens a given frame (the Figure 1 button uses `clip=uci_cycle_active&frame=42`). |
| Research Proposal / Technical Report | `/proposal/` | `src/proposal.ts`, `src/proposal_report.ts`, `src/proposal_content.ts`, `src/planning_view.ts` | Short default report: abstract, Figure 1 (report variant: tools, parameters, proposed lane), four technical answers (input → mechanism → output, finding, current limit, implementation links at the audited commit 5a1505d and evidence links), scope. The full V4 report, the algorithm table and Appendix A (Q1–Q4, D1–D7, plan, budget) are native disclosures with their original anchors; a direct link opens them. |
| Exp Logs | `/logs/` | `src/logs.ts`, `src/usage.ts`, `docs/exp_logs.json` → `scripts/17_export_exp_logs.py` | Claude token usage header (from `docs/token_usage.json`, `scripts/30_token_usage.py`), then the experiment archive E01–E30. |
| (legacy) | `/#s1`…`/#s5`, `/#validation`, `/#lab`, `/#x-anatomy`, `/docs/`, `/report.html` | `src/home.legacy.ts` | Redirects to V4 sections (`#q1`…`#pm`), to `/demo/` or to Exp Logs. |

- **Numbers:** every number on the homepage is read from a file: `figure1/figure1.json` (script 23), `evidence.json` (script 25, incl. the E25 promotion gate), `facts.json`, `planning.json` or `anatomy.json`. The static HTML text equals the rendered text (`scripts/26_sync_static_home.py`, unit test).
- **Figure 1 assets** (`demo-data/figure1/`) come from `scripts/23_figure1.py` (Slurm via `scripts/23_figure1_job.sh`) and the paired anchor `results/deformation/paired_anchor.json` (`scripts/22_paired_anchor.py`).
- **Clips** (`demo-data/clips/`) are exported by `scripts/18_fem_trajectory_analysis.py --clips configs/clips.json`, only from COMPLETED runs (strict reader `src/mimdt/fem_runs.py`).
  - The opencap squat and the full-trace clips carry the E25 caveats in their provenance line.
  - VL frames are int16 displacements from `V0_femur_frame`. The browser applies the bone transform exactly once: `world = Δ_femur(t) · femRef · x_femurFrame(t)`.
- **Publication entry point:** `scripts/publish_v4.sh` runs 22 → 23 → 25/26 → 15/17 → `web_test_job` → `publication_check`.
- **Motion previews (E32):** one offline-encoded paired movie (`demo-data/figure1/paired.{mp4,webm}`, poster = frame 42; `figure1.json` `video` gives fps, frame count, peak frame, identity frame map, encoded vs recorded time) is shared by Figure 2 and the `/demo/` entry through `src/paired_preview.ts`: sources carry `data-src` until the player is within ~300 px of view, codec-qualified `type` attributes make the browser fetch exactly one encoding (MP4 where H.264 decodes, else WebM), autoplay needs ≥ 50 % visibility and allowed motion (not with reduced motion or data saver), explicit pause is remembered. `/demo/` imports the 3D viewer only on 'Open interactive 3D' or a viewer deep link (`?clip`, `?frame`, `?paused`), and hands over the displayed frame. Q2 keeps its scrubber: a second loop would only replay the trace/pose relationship the reader can already drag.
- **Theme:** `src/site.css` defines every colour as a token with a light and a dark palette (`prefers-color-scheme`, no toggle); WebGL clear colours are read from `--viewport-bg` / `--viewport-inset` on the host and follow live OS changes (`viewer.ts`). Scientific renders keep their calibrated white background on a neutral figure plate (`.plate`).
- **i18n:** `src/i18n.ts` plus page dictionaries (`registerDict`; key parity is tested). A language switch re-renders text only. `onBeforeLang` keeps the block being read in place.

## Offline package
Download `MIM-DT-demo-offline.tar.gz` from the latest release on <https://github.com/siyuan-mei/MIM-DT/releases>. Earlier sites stay available in `v3.0.0-poc` and `v1.0.0-poc`. Check the download against the `.sha256` asset, then:
```bash
tar -xzf MIM-DT-demo-offline.tar.gz && cd MIM-DT-demo
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000/
```
Opening `index.html` via `file://` does not work, because browsers block `fetch` of local files. `scripts/web_test_job.sh` builds the package and runs the e2e suite against the extracted archive.

## Development
```bash
cd web && npm ci && npm run dev        # http://localhost:5173/MIM-DT/
npm run build && npm run preview       # production build (+ asset check)
npx vitest run                          # data-contract + homepage unit tests
npx playwright test                     # headless e2e (needs `npx playwright install chromium`)
```
Local jobs serve the build with `scripts/serve_range.py` (HTTP Range like GitHub Pages; `python -m http.server` makes media unseekable) on a per-job port. On Helma, run `sbatch scripts/web_test_job.sh` (build, unit, e2e under `/MIM-DT/`, offline package + offline e2e). Visual QA: `sbatch scripts/web_v4_shots.sh`. Performance: `sbatch scripts/web_perf_bench.sh`.

## What the browser computes
The browser handles rendering, camera, visibility, rigid bone transforms, vertex updates from precomputed int16 frames and SVG charts. It runs no inference and no FEM.

## Tests
- **vitest:** dictionaries, data contracts, homepage. The homepage checks cover the anchor, static = runtime text, gate/evidence, Figure 2 honesty and legacy targets.
- **Playwright** (`tests/e2e/home.spec.ts`, `demo.spec.ts`, `proposal.spec.ts`, `logs.spec.ts`), checked:
  - Figure 1 on the first screen; fixed section order; zero GLB/FEM requests on landing;
  - paired video, Q1 pick, Q2 scrub, language switch keeps state, 3D hand-over;
  - 390 px without WebGL and reduced motion;
  - legacy routes; viewer readback with negative controls; rapid clip switching;
  - report anchors and the Figure 2 lanes.

## Measured (cold cache, `results/metrics/web_perf_v4.json`, E29)
Five runs per profile; headless Chromium with SwiftShader software WebGL; V3 = release `98d5896`.

| Profile | Metric | V3 | V4 |
|---|---|---|---|
| Phone (10 Mbps / 100 ms RTT / 4× CPU) | first figure | 5455 ms | 408 ms |
| | LCP | 1112 ms | 360 ms |
| | first-view bytes | 5.24 MB | 0.32 MB |
| | click → first 3D frame | — | 2876 ms |
| Desktop | first figure | 195 ms | 12 ms |
| | click → 3D | — | 197 ms |
| | frame p95 | 33.3 ms | 16.8 ms |

No integrated-GPU laptop was available, so frame rates on such hardware were not measured.
