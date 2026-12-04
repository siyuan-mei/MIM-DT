# Implementation status (resume point for future sessions) — 2026-12-03 (V4)

Legend: ✅ done & verified · 🟡 partial · ❌ failed (documented) · ⬜ not started

| Stage | Item | Status | Evidence / notes |
|---|---|---|---|
| P0 | Helma audit, inode constraint, 5 SIF environments | ✅ | research_log E01, `environments/` |
| P0 | Git repo + GitHub remote (`main`) | ✅ | |
| P9 | GitHub Pages via GitHub Actions | ✅ | `deploy-pages` run 47045337475: vitest + build + Playwright e2e passed, deployed `606a224` |
| P1 | UM dataset download + MD5, DICOM→NIfTI voxel-exact, reference decode, laterality | ✅ | E02, E04 |
| P1 | OpenCap squat trial + UCI EMG | ✅ | cross-subject, `data/manifest.json` |
| P2 | MuscleMap v1.4 inference (3 inputs) | ✅ | v0 failure documented (E05) |
| P2 | Per-structure benchmark, robustness experiment | ✅ | mean Dice 0.838 / 0.807 |
| P3 | Surface reconstruction + mesh QA (67 ref + 40 pred) | ✅ | E07 |
| P3 | Gmsh tetrahedral VL mesh | ✅ | 10,855 tets, 0 inverted |
| P3/P9 | Web anatomy explorer | ✅ | e2e test passed |
| P4 | Bone registration + TPS + landmark checks | ✅ | E08 |
| P4 | Personalized OpenSim model | 🟡 | HJC personalized; knee/foot joint model inconsistent with MRI pose; .osim not redistributed |
| P5 | Motion: OpenCap IK reproduction + transfer | 🟡 | raw-video inference not reproducible (no calibration) |
| P6 | EMG → activation | ✅ | relative normalization; VM proxy |
| P7 | Geometric deformation (Model A) | ✅ | E11 |
| P8 | ArtiSynth minimal verification | ✅ | beam within 0.4 % |
| P8 | MRI-derived VL FEM | ✅ | a ≤ 0.75 and knee 0–90° converged; a = 1.0 failures explained and recovered with dt 0.5 ms (E23); h10 mesh unsupported, h6/h4/h3 convergence (E24) |
| P9 | Website, Pages workflow, offline package, screenshots | ✅ | see README / web_demo.md |
| P10 | Docs 01–04, research log, roadmap | ✅ | |
| V2 | Three-layer bilingual website (demo / proposal / docs), evidence classes, traceability | ✅ | E15; e2e 1533116 (local) + 1533123 (live); Actions deploy-pages 47054641156, tests 47054641238 |
| V3 | Export-chain audit (identity, units, coverage, penetration of V1 states) | ✅ | E16, `scripts/16_audit_deformation_export.py` |
| V3 | Trajectory-driven VL FEM (UCI cycle + full trace, active vs activation-off; OpenCap passive) | ✅ | E17/E18, `VLFemTrajectory`, model M3 (femur + VI compliant contact) |
| V3 | Interfaces: femur contact + VI passive obstacle, sliding measured | 🟡 | E19; deformable VL–VI coupling and image-confirmed attachments not done |
| V3 | Local mechanics + convergence (dt, mesh) | ✅ | E20 |
| V3 | Browser readback with negative controls; homepage + video fallback; Proposal Q1–Q4; Exp Logs archive | ✅ | E21/E22 |
| V2 | Project management (data/annotation budget, PoC Gantt, resources, budget) | ✅ | `scripts/15_project_planning.py`, planning assumptions |
| V4 | Paired anchor (16.487 mm, frame 42), Figure 1 (matched views, difference map, section, trace, video), Figure 2 | ✅ | E27, scripts 22/23/24 |
| V4 | Result-first research homepage (Figure 1 → Q1–Q4 → PM), viewer at `/demo/`, legacy anchors | ✅ | E27; `web/index.html`, `src/home.ts`, `src/demo.ts` |
| V4 | Technical report (sections 1–7 + Appendix A), shared Figure 2 with proposed lane | ✅ | `src/proposal_report.ts` |
| V4 | FEM failure investigations: act_a1.0 (dt 0.5 ms), h10, element 8740 plate edge, opencap penetration, passive load, force range | ✅ | E23–E26, `docs/fem_failure_investigation.md` |
| V4 | Promotion gate (quality + contact, frame 42 and full trajectories) | ✅ | E25, `results/fem_diag/promotion_gate.json`: frame 42 admissible, 105/110 frames |
| V4 | Integrity fixes: strict run reader, 08g attempts/exit codes, Java write loop, script 18 sampling/extrema/cache/slip/CSA/force sign, 18b compatibility | ✅ | E26, `src/mimdt/fem_runs.py`, tests 26 passed |
| V4 | Input fixes: stage-05 single TPS fit, 08f trajectory gate, stage-10 anti-aliased EMG display, publication entry point | ✅ | E28, `scripts/publish_v4.sh`, `tests/test_v4_inputs.py` |
| V4 | Cold-cache performance V3 vs V4 | ✅ | E29, `results/metrics/web_perf_v4.json` |
| V4→V5 | Distributed distal attachment (E30, pre-registered) | ✅ run | worst J 0.035 → 0.28, paired 16.63 mm, 110/110 admissible; not adopted for the released pair (M3 kept as recorded) |
| V4→V5 | Deformable vastus intermedius (E30) | ❌ not solvable | all dynamic runs (pre-registered + dt 1 ms retries + revision r1) fail by VI inversion; needs an aponeurosis/tendon model |
| V4 | Mesh-aware clip export (h4 pair) | ⬜ | optional; script 18 assumes the h6 node map |
| — | Integrated-GPU browser benchmark | ⬜ | no such hardware available |
| — | Cross-subject generalization | ⬜ | designed only (docs/04) |

## V5 release (reader-facing audit, 2026-12-04)
| Item | Status | Evidence |
|---|---|---|
| Light/dark from the OS at first paint and live, all pages, controls, charts, method nodes, WebGL clear colours | ✅ | `web/tests/e2e/theme.spec.ts`; `results/metrics/web_v5_audit_{before,after}.json` |
| Method first: Figure 1 = shared method graph (HTML nodes, measured connectors, wide/stacked/narrow by container width), static markup at build | ✅ | `web/src/method_fig.ts`, `vite.config.ts`; e2e geometry at 390/768/1440 EN/ZH (labels ≥ 14 px, titles ≥ 16 px, 0 overflow) |
| Figure 2 = paired activation-on/off; Q1–Q4 topic frames; glossary | ✅ | `web/index.html`, `web/src/home.ts` |
| MRI pick by per-pixel label identity (ref/pred label rasters), localized, per overlay, rapid-change safe | ✅ | `scripts/06b_export_mri_label_rasters.py`; e2e MRI regression |
| Proposal: short default (abstract, method, four answers with implementation/evidence links at 5a1505d, scope), full report in disclosures | ✅ | `web/src/proposal.ts`, `proposal_report.ts`; overstatements corrected (surface preservation, atlas comparison) |
| Claude token usage header (Exp Logs + research log) from one aggregate | ✅ | `scripts/30_token_usage.py`, `docs/token_usage.json` |
| Numerical sentinel: shipped clips recompute 16.487187 mm at frame 42, files identical to 5a1505d | ✅ | `scripts/31_clip_sentinel.py`, `results/metrics/clip_sentinel.json` |
| E30 boundary-model investigation | ✅ (partial result) | `docs/fem_boundary_investigation.md` |
| Pre-rendered paired motion previews (Q3, /demo/ entry), language-neutral movie, viewer only on request | ✅ | E32; `web/src/paired_preview.ts`, `web/tests/e2e/preview.spec.ts` |
| Final HSMR-style homepage (Figure 1 four animations, Figure 2 muscle dynamics, Figure 3 compact method, More Results, PM); viewer layout stability | ✅ | E33; `scripts/32_homepage_media.py`, `web/src/figures.ts` |

## V4 release checklist
- [x] One canonical homepage at `/MIM-DT/` with the brief's title, subtitle, verified author and the four resources in order
- [x] Section order 0 (Figure 1, 3 contributions, Figure 2) → Q1 → Q2 → Q3 → Q4 → 5 PM; each Q has a result, metrics, settings, limitation → next test
- [x] Figure 1: frame 42, matched femur-fixed views, locator, difference map (0–50 mm), section, trace, scope note
- [x] Promotion gate checked at frame 42 and over both full trajectories (E25)
- [x] Figure 2: original accessible SVG; implemented vs proposed separated; architecture ambiguity fixed at its source (`method_fig.ts`)
- [x] Integrity fixes (Appendix A) and FEM investigations with predeclared hypotheses (E23–E28)
- [x] Lab failed-runs notice links each run to its investigation (`deformation/failure_dispositions.json`)
- [x] Performance protocol: V3 `98d5896` vs V4, cold cache, 5 runs per profile, 10 Mbps / 100 ms / 4× CPU; first figure 408 ms ≤ 2.5 s
- [x] Bilingual technical report with Q1–Q4 / D1–D7 cross-reference
- [x] Tests: unit, e2e under `/MIM-DT/`, offline e2e, Python suite, publication check (final run recorded in `research_log.md`)
- [x] Deployed: `deploy-pages` run 47174987220 + `tests` 47174987087 succeeded; build-info `e7a6ee4`; Figure 1 assets, evidence, Exp Logs (29), `/demo/`, `/proposal/`, `/logs/`, legacy `/docs/` and `/report.html` return 200 with local byte sizes; live Playwright 10/10 (Slurm 1539199). The first V4 push `33cdc0b` failed the e2e gate (run 47170188636, Figure 1 header wrap at 390 px) and was not deployed.

## Slurm job record (main jobs)
| Job | Stage | Result |
|---|---|---|
| 1532244 | ingest | failed (`/usr/bin/time` missing) → fixed |
| 1532249 | ingest | ✅ 5 min, 18.2 GiB |
| 1532264, 1532275 | MuscleMap | failed: `$WORK` not visible on h100 → staging |
| 1532295 | MuscleMap v0 | ran; results invalid (chunking/storage-order bug), kept as evidence |
| 1532347 | MuscleMap | failed (flawed sanity assertion) → exact check |
| 1532353 | MuscleMap (RAS) | ✅ 46/11/40 s inference |
| 1532354, 1532371 | benchmark, meshes | ✅ |
| 1532356 → 1532428 | registration | ✅ after two fixes (E08) |
| 1532429 → 1532446 | OpenSim | ✅ after hierarchical fit + bounds |
| 1532369/415/432 | FEM beam | ✅ |
| 1532482 | FEM VL | cancelled (boundary fix) |
| 1532488 | FEM VL matrix | ✅ except a=1.0, h10 |
| 1532567 | a=1.0 retry | ❌ same element |
| 1532487, 1532509 | geometric model, EMG | ✅ |
| 1532568, 1532583/95 | export + renders | ✅ |
| 1532638, 1532641 | web build + Playwright e2e | ✅ (after flattening fix) |
| 1532657 | e2e against deployed site | ✅ |
| 1533097, 1533109, 1533116 | V2 web build + vitest + Playwright e2e | 1533109 ❌ (test race, fixed) → 1533116 ✅ |
| 1533123 | V2 e2e against deployed site (commit dfb8115) | ✅ 3/3 |
| 1534244 | E19 boundary-condition matrix (8 runs) | ✅ all completed |
| 1534280 | traj_main (M1 hard contact / M2 / B0) | M1 knee-motion runs ❌ (documented), M2 + B0 cycle ✅ |
| 1534296 | traj_m3 (main model, 10 runs) | ✅ except OpenCap dt 2 ms ❌ |
| 1534322 | OpenCap retry dt 1 ms | ✅ |
| 1534339 | convergence (dt 1 ms, mesh h4) | ✅ |
| 1534460, 1534497 | video capture; web build + vitest 25/25 + Playwright 8/8 under /MIM-DT/ | ✅ |
| 1534679 | V3 live e2e against the deployed site (488ae1b) | ✅ 8/8 |
| 1537599, 1537950, 1538112 | V4 Figure 1 renders | ✅ |
| 1537625, 1537628 | V4 TPS single fit; EMG display | ✅ (history reproduced 0.0 mm; solver arrays bit-identical) |
| 1537557, 1537600–1537604, 1537612, 1537613, 1537814 | V4 FEM diagnostics (V1 repro/variants/conv, M3, h3 mesh) | ✅ completed (failing variants documented) |
| 1538087, 1538088, 1538295, 1538411, 1538420 | V4 M3 re-analysis, cycle pair, h3 trajectories, h4 full pair | ✅ completed (h3 passive arm ❌ documented) |
| 1538189 | V4 web build + unit + e2e + offline package/e2e | ✅ 33/33, 10/10, 10/10 |
| 1538273 | V4 cold-cache performance benchmark | ✅ |
| 1538928, 1538929 | V4 final web build/e2e/offline; full pytest (49) | ✅ |
| 1539178, 1539182 | Figure 1 wrap regression check without / with fix | ❌ (22 px, expected) / ✅ |
| 1539199 | V4 live e2e against the deployed site (e7a6ee4) | ✅ 10/10 |
| 1542709, 1542811 | E34 demo mobile-overflow fix (local) and live e2e (d66e5b0) | ✅ 14/14, 27/27 |
| 1542858 | E34 web build + unit + e2e + offline package/e2e → release v5.1.0-poc | ✅ 42/42, 27/27, 27/27 |

## Environment quick reference
`source env.sh`; images in `$MIMDT_ENV_DIR`; raw data `$MIMDT_DATA/*/raw` (read-only); processed
`MIMDT_UM_5T6TZ7_v1.2/processed_v1`; heavy data `$MIMDT_WORK`. See `environment_setup.md`.
| 1541788, 1541797, 1541839 | V5 E30 boundary investigation (smoke, matrix, retries + r1) | ✅ completed (DA ✅; deformable VI ❌ documented) |
| 1541857, 1541859 | V5 MRI label rasters + check | ✅ 0 mismatches |
| 1541924 | V5 baseline audit (5a1505d) | ✅ |
| 1542088, 1542097 | V5 language-neutral paired movie | ✅ |
| 1542209, 1542210 | V5 motion benchmark before/after | ✅ |
| 1542192 | V5 web tests (unit 38, e2e 24, offline 24) | ✅ |
| 1542359 | V5 homepage media (Figures 1–2) | ✅ |
| 1542307, 1542437 | V5 final-homepage audit before/after | ✅ |
