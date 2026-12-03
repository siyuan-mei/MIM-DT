# Implementation status (resume point for future sessions)

Legend: ✅ done & verified · 🟡 partial · ❌ failed (documented) · ⏳ in progress · ⬜ not started

| Stage | Item | Status | Evidence / notes |
|---|---|---|---|
| P0 | Helma audit, inode constraint, SIF environments | ✅ | `docs/research_log.md` E01, `environments/` |
| P0 | Git repo + GitHub remote (`main`) | ✅ | first push 2026-12-03 |
| P1 | UM dataset download + MD5 verification | ✅ | `data/manifest.json` |
| P1 | DICOM→NIfTI, geometry verification, reference decode | ⏳ | `scripts/01_ingest_um.py` |
| P1 | OpenCap squat trial + UCI EMG download | ✅ | manifest; cross-subject |
| P2 | MuscleMap v1.4 inference | ⬜ | weights cached (md5 verified) |
| P2 | Per-structure benchmark | ⬜ | |
| P2 | Resolution-degradation experiment | ⬜ | |
| P3 | Surface reconstruction + mesh QA | ⬜ | |
| P3 | Gmsh tetrahedral mesh (VL) | ⬜ | |
| P3 | Web anatomy explorer | ⬜ | |
| P4 | Bone frames, OpenSim personalization | ⬜ | |
| P5 | Motion (OpenCap IK verification, transfer) | ⬜ | |
| P6 | EMG → activation | ⬜ | |
| P7 | Geometric deformation baseline | ⬜ | |
| P8 | ArtiSynth minimal + MRI-derived VL FEM | ⬜ | |
| P9 | Website complete + Pages deployment + offline pkg | ⬜ | |
| P10 | Reports RQ1–RQ4, roadmap | ⬜ | |

## Environment quick reference
- `source env.sh`; images in `$MIMDT_ENV_DIR` (`mimdt-imaging|opensim|artisynth|node.sif`).
- Raw data: `$MIMDT_DATA/MIMDT_UM_5T6TZ7_v1.2/raw` (zips, read-only); processed: `…/processed_v1`.
- Heavy/extracted data: `$MIMDT_WORK` (= `$WORK/mimdt`).
- Slurm: `sbatch slurm/cpu.sbatch img|osim script.py`, `sbatch slurm/gpu.sbatch script.py`.

## Slurm job record
| Job ID | Stage | Partition | Result |
|---|---|---|---|
| 1532244 | ingest | preempt_cpu | failed immediately: `/usr/bin/time` missing on compute node (wrapper fixed) |
| 1532249 | ingest | preempt_cpu | running |
