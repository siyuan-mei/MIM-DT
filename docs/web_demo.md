# Web demo

Public: https://siyuan-mei.github.io/MIM-DT/ — built, tested (vitest, Playwright e2e) and deployed by `.github/workflows/deploy-pages.yml`
on every push to `main` (screenshots uploaded as the `e2e-screenshots` artifact).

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
