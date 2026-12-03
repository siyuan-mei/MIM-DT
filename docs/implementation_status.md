# Implementation status (resume point for future sessions) — 2026-12-03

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
| P8 | MRI-derived VL FEM | 🟡 | a ≤ 0.75 and knee 0–90° converged; a = 1.0 ❌ (1 retry); 10 mm mesh ❌ |
| P9 | Website, Pages workflow, offline package, screenshots | ✅ | see README / web_demo.md |
| P10 | Docs 01–04, research log, roadmap | ✅ | |
| V2 | Three-layer bilingual website (demo / proposal / docs), evidence classes, traceability | ✅ | E15; e2e 1533116 (local) + 1533123 (live); Actions deploy-pages 47054641156, tests 47054641238 |
| V3 | Export-chain audit (identity, units, coverage, penetration of V1 states) | ✅ | E16, `scripts/16_audit_deformation_export.py` |
| V3 | Trajectory-driven VL FEM (UCI cycle + full trace, active vs activation-off; OpenCap passive) | ✅ | E17/E18, `VLFemTrajectory`, model M3 (femur + VI compliant contact) |
| V3 | Interfaces: femur contact + VI passive obstacle, sliding measured | 🟡 | E19; deformable VL–VI coupling and image-confirmed attachments not done |
| V3 | Local mechanics + convergence (dt, mesh) | ✅ | E20 |
| V3 | Browser readback with negative controls; homepage + video fallback; Proposal Q1–Q4; Exp Logs archive | ✅ | E21/E22 |
| V2 | Project management (data/annotation budget, PoC Gantt, resources, budget) | ✅ | `scripts/15_project_planning.py`, planning assumptions |
| — | Integrated-GPU browser benchmark | ⬜ | no such hardware available |
| — | Cross-subject generalization | ⬜ | designed only (docs/04) |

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

## Environment quick reference
`source env.sh`; images in `$MIMDT_ENV_DIR`; raw data `$MIMDT_DATA/*/raw` (read-only); processed
`MIMDT_UM_5T6TZ7_v1.2/processed_v1`; heavy data `$MIMDT_WORK`. See `environment_setup.md`.
