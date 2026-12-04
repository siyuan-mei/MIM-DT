# MIM-DT — Multimodal Individualized Muscle Digital Twin

**Design of an Individualized Muscle Digital Twin System Based on Multimodal Data Fusion**
· 基于多模态数据融合的个体化肌肉数字孪生系统设计

**V1.0 — training-free proof of concept** · website: browser-tested (Playwright e2e against the live site) ·
offline demo: [latest release](https://github.com/siyuan-mei/MIM-DT/releases/latest) (earlier sites: [v5.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v5.0.0-poc), [v4.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v4.0.0-poc), [v3.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v3.0.0-poc), [v1.0.0-poc](https://github.com/siyuan-mei/MIM-DT/releases/tag/v1.0.0-poc))

### ▶ Website (English / 简体中文)
| Page | URL | Content |
|---|---|---|
| Home | <https://siyuan-mei.github.io/MIM-DT/> | research page: Figure 1 method graph (how the muscle twin is built and driven, Q1–Q4), Figure 2 paired activation-on/off comparison (16.5 mm rigid-aligned RMS at frame 42), Q1–Q4 interactive sections, light/dark, EN/简中 |
| Interactive demo | <https://siyuan-mei.github.io/MIM-DT/demo/> | 3D viewer of the exact FEM frames (whole limb + femur-fixed inset, clip switch, active ↔ activation-off); anatomy explorer and historical FEM-state lab on demand |
| Research Proposal / Technical Report | <https://siyuan-mei.github.io/MIM-DT/proposal/> | technical report (methods, experiments, results R1–R4, limitations, prospective validation, Q/D cross-reference), followed by an appendix with the four assignment questions (anatomy, multimodal fusion, deformation, validation), seven deliverables, architecture (offline build / online path), 12-week PoC plan and budget |
| Exp Logs | <https://siyuan-mei.github.io/MIM-DT/logs/> | every experiment with code, inputs/outputs, command, Slurm jobs, metric, baseline, result, failures and blockers; traceability and reproducibility (`/docs/` redirects here) |

![Home](results/figures/final_homepage/after_en_1440_first.png)

## Motivation and scope
Muscle digital twins need subject-specific anatomy, motion, activation and tissue mechanics in one consistent
model. V1.0 builds this chain end-to-end for **one real MRI case** (right lower limb, Universiti Malaya, CC0),
focuses on the **vastus lateralis**, trains **no** neural network, and labels every cross-subject or unvalidated
component explicitly.

## What runs (and what came out)
| Step | Method | Result (measured) | Evidence |
|---|---|---|---|
| MRI ingestion | dcm2niix, voxel-exact check vs stitched NRRD, LPS/RAS explicit | 7 series identical to NRRD; right limb verified | B |
| Segmentation | MuscleMap v1.4 (pretrained, H100) | mean Dice **0.838** (38 structures), VL **0.917**, HD95 5.8 mm | A |
| Robustness | PSF + 2.3×2.3×3 mm degradation | Dice −0.031; small structures degrade more (ρ = −0.39) | A |
| 3-D reconstruction | Flying Edges + windowed-sinc, mesh QA | 107 watertight meshes; 0.09 mm to published STL | A/B |
| Functional personalization | similarity-ICP + 3-D TPS → Rajagopal OpenSim | surface 0.6–1.3 mm; HJC 9.7 mm (→ MRI sphere fit) | A/B |
| Motion | OpenCap squat (other subject), IK reproduction, coordinate transfer | IK reproduced ≤ 0.33° | B |
| EMG | UCI sEMG (other subject) → 60 Hz notch → envelope → activation dynamics | r = 0.73 with seated gravity demand (descriptive) | C |
| Deformation A | attachment-aware skinning + exact volume constraint | ΔV = 0 (skinning alone +14 %), 6 ms/frame | B |
| Deformation B | ArtiSynth FEM (Mooney–Rivlin + Blemker), Gmsh tets, Laplacian fibres | beam vs analytic ≤ 0.4 %; VL 36→435 N (a 0.05→0.75), ΔV ≤ 0.44 %; a = 1.0 diverged | B |
| Website | Vite + TS + Three.js, three bilingual pages, GitHub Pages, offline package | Playwright e2e (state-preserving language switch, layouts 390–1400 px) passes | B |

A = independent validation, B = numerical verification/reproducibility, C = illustrative. **No result is claimed
as in-vivo validated deformation; no cross-subject generalization is claimed.**

| Squat (transferred) with deforming VL | FEM activation state | MRI inspector |
|---|---|---|
| ![](results/figures/web_screenshots/05_motion_pose.png) | ![](results/figures/web_screenshots/08_deformation_fem.png) | ![](results/figures/web_screenshots/04_mri_inspector.png) |

## Documentation
[Overview](docs/00_project_overview.md) · [RQ1 anatomy](docs/01_anatomical_reconstruction.md) ·
[RQ2 fusion & motion](docs/02_multimodal_fusion.md) · [RQ3 deformation](docs/03_muscle_deformation.md) ·
[RQ4 validation](docs/04_validation_generalization.md) · [Research log](docs/research_log.md) ·
[Data availability](docs/data_availability.md) · [Environment & reproduction](docs/environment_setup.md) ·
[Limitations & future work](docs/limitations_and_future_work.md) · [Roadmap](docs/roadmap.md) ·
[Literature](docs/literature_review.md) · [Web demo](docs/web_demo.md) · [Status](docs/implementation_status.md) ·
[Interview summary](docs/interview_summary.md) · [Project management](docs/project_management.md) ·
[Data provenance](docs/data_provenance.md) · [FEM failure investigation](docs/fem_failure_investigation.md)

## Repository structure
```
configs/        case + anatomical mapping table      src/mimdt/      Python library (geometry, IO, metrics, meshing, boundary)
environments/   Apptainer definitions + build script  src/artisynth/  ArtiSynth Java models (beam verification, VL FEM)
scripts/        01–15 pipeline stages, job scripts    slurm/          generic CPU/GPU Slurm wrappers
results/        metrics, figures, motion, deformation web/            static site (Vite/TS/Three.js) + demo-data
tests/          Python unit tests                     docs/           technical documents
data/manifest.json  machine-readable provenance
```

## Reproduce
See [docs/environment_setup.md](docs/environment_setup.md) (Helma/Slurm, Apptainer). Website locally:
`cd web && npm ci && npm run dev`. Offline demo: download the release archive, `python3 -m http.server`.

## Data and licences
UM MRI dataset (CC0, doi:10.22452/RD/5T6TZ7); OpenCap public session (derived joint angles only); UCI EMG dataset
(CC BY 4.0, doi:10.24432/C5ZW3P); MuscleMap code and weights (MIT). Details: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

**Licence:** the MIM-DT source is publicly viewable but **All Rights Reserved** ([LICENSE](LICENSE)). Research
prototype — not a medical device.
