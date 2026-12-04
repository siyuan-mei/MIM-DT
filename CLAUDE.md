# MIM-DT — persistent project instructions (for Claude Code sessions)

MIM-DT V1.0: **Multimodal Individualized Muscle Digital Twin**, training-free proof of concept.
Public repo: https://github.com/siyuan-mei/MIM-DT (default branch `main`, public, All Rights Reserved).
Website: https://siyuan-mei.github.io/MIM-DT/ (GitHub Pages via Actions, `web/`).

## Hard rules
- **No training / fine-tuning** of any network; pretrained inference (MuscleMap) only.
- Never fabricate results, ground truth, data availability or subject correspondence.
- Original datasets are read-only (`$MIMDT_DATA/*/raw`). Processed outputs go to versioned dirs.
- Every result carries a provenance category (see `src/mimdt/provenance.py`).
- Cross-subject motion/EMG must be labeled `cross_subject_transfer` everywhere (docs + web).
- Do not publish raw MRI/DICOM, videos, third-party weights, or large binaries. UM dataset is CC0
  (derived meshes publishable); OpenCap: only derived joint angles; UCI EMG: CC BY 4.0 (attribute).
- Do not commit: `*.nii*, *.nrrd, *.sif, *.zip`, caches, `node_modules`, raw Slurm logs.

## Helma specifics (verified 2026-12-03)
- `/hnvme` workspace **inode quota is nearly exhausted** (~54K of 61K soft). Keep file counts tiny:
  SIF images in `envs/mimdt/`, raw data as zips; extracted data, external clones, caches,
  node_modules and heavy intermediates live under `$WORK/mimdt` (`MIMDT_WORK`).
- Account `iwi5`. GPU: `h100` partition (1 GPU max for this project). CPU: `preempt_cpu`/`cpu`.
- No host pip/java/node. All tooling runs in Apptainer images (`environments/*.def`,
  built on frontend via `environments/build_containers.sh`, RRZE DockerHub mirror).
- `source env.sh` before running anything; use `mimdt_py img|osim ...` helpers.

## Pipeline & interfaces (file-based)
data ingest (img) → MuscleMap seg (img, GPU job) → benchmark → meshes (img) → web assets (img)
→ landmarks/frames + OpenSim personalization (osim) → motion (osim) → EMG/activation (img)
→ geometric deformation (img) → ArtiSynth FEM (artisynth) → web export → `web/` build (node).

## Protocol after each milestone
diff review → secrets/size check (`scripts/publication_check.py`) → tests → update
`docs/implementation_status.md` + `docs/research_log.md` → commit → push → verify remote.
No force-push. Identity is repo-local (GitHub noreply address).

## Current state (2026-12-04) — see docs/implementation_status.md
- Final homepage (E33): HSMR order Figure 1 (4 animations, `media/figure1`, `scripts/32_homepage_media_job.sh`) → Figure 2 (stills+signals, `media/figure2`)
  → Figure 3 (compact method) → More Results Q1–Q4 → PM; markup from `src/figures.ts` (also injected at build). Audit: `scripts/web_hsmr_audit.sh`.
- V5 (reader audit): light/dark tokens in `site.css` (no hard-coded page colours; WebGL clear colour from `--viewport-bg`); Figure 1 = method graph
  (`method_fig.ts`, HTML nodes + routed connectors, static markup injected by `vite.config.ts`), Figure 2 = paired render (`#paired`; legacy `#fig1`/`#fig2`
  forwarded); MRI pick via `mri/*_lab.png` label rasters; Proposal = short default + disclosures; token header from `scripts/30_token_usage.py`.
  E30: distributed distal attachment works (not adopted), deformable VI not solvable. Audit: `scripts/web_v5_audit.sh`, sentinel `scripts/31_clip_sentinel.py`.
- V4 (branch v4-report-page): Home = research page (Figure 1 paired active vs activation-off at frame 42 → contributions + Figure 2 → Q1–Q4
  → PM; numbers only from `figure1/figure1.json`, `evidence.json`, facts/planning); 3D viewer moved to `/demo/` (`src/demo.ts`, `hero.ts`);
  `/proposal/` = technical report + Appendix A. Rebuild with `scripts/publish_v4.sh`. FEM runs are read only via `src/mimdt/fem_runs.py`
  (strict reader); promotion gate in `results/fem_diag/promotion_gate.json` (E25). Static homepage text must equal runtime text (script 26).
- V3 (branch v3-mechanics-home): Home = one hero clip (exact FEM frames, `src/hero.ts`), `/proposal/` (Q1–Q4, D1–D7), `/logs/`
  (Exp Logs from `docs/exp_logs.json` via script 17; `/docs/` redirects). FEM main model M3 = `VLFemTrajectory` with femur + VI
  compliant contact; clips only from COMPLETED runs (`scripts/18 … --clips configs/clips.json`); browser readback test must pass.
- V2 website: three bilingual layers `/` (sections 0–5), `/proposal/`, `/docs/`; numbers only from `facts.json`/`planning.json`
  (scripts 12, 15). EN/ZH dictionaries must keep key parity (unit test). Language switch must never change view state.
- Pages deployed by GitHub Actions (`deploy-pages.yml`) on every push to `main`; `tests.yml` runs unit + web tests.
  Local Helma build/test: `sbatch scripts/web_test_job.sh` (also produces the offline package).
- Known Helma quirks: `$WORK` absent on h100 nodes (stage tars into $TMPDIR); autofs needs host-side `ls` before
  apptainer; Vite must write output to node-local $TMPDIR (NFS hang); VTK 9.3 renders need `xvfb-run` (imaging-v2).
- Bounded-retry policy applied to FEM a=1.0 (failed twice, root cause analysed in research_log E12).
