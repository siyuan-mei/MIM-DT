# Web demo

Public: https://siyuan-mei.github.io/MIM-DT/ — currently served from branch `gh-pages` (production build made and tested on Helma,
`scripts/web_test_job.sh`). The GitHub Actions workflow (`deploy-pages.yml`, branch `ci-workflows`) is ready but could not be
pushed: the token lacks the `workflow` scope. After `gh auth refresh -s workflow`, push it and set Pages source to *GitHub Actions*.
Static site (Vite + TypeScript + Three.js 0.170, no backend). Works on any modern browser with WebGL; without
WebGL it shows rendered figures.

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
Assets in `web/public/demo-data/` are produced by `scripts/06, 11, 12, 13` from the scientific outputs.

## What the browser computes
Rendering, camera, visibility, rigid node transforms (bones), vertex updates from precomputed int16/float32 frames,
SVG charts. No inference, no FEM. Knee/activation controls snap to computed states.

## Measured
- Asset volume: ~2.9 MB until the first interactive anatomy view, ~16 MB total (12.3 MB transferred in the full e2e test).
- Initial scene 161 k triangles; predicted anatomy lazily loaded (110 k).
- Browser test environment: headless Chromium 131 (Playwright 1.49.1), SwiftShader software WebGL, Helma CPU node.
  **No integrated-GPU laptop was available — frame rates on such hardware were not measured.** The page shows a
  live per-frame render-time readout in section F so a reviewer can measure on their own device.
