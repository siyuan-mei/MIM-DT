# Third-party notices

MIM-DT original code is All Rights Reserved (see `LICENSE`). The following third-party materials are
**used, referenced or downloaded at run time**; none of their source code is copied into this
repository unless stated. Their licenses are not changed by this project.

## Data
| Material | Use in MIM-DT | License / terms | Redistributed here? |
|---|---|---|---|
| Vivekanandan & Usman, *A Three-Dimensional Lower Extremity Musculoskeletal Geometry Model of An Asian Male*, Universiti Malaya Research Data Repository, v1.2, doi:10.22452/RD/5T6TZ7 | primary MRI case, reference segmentation, reference STL | CC0 1.0 | Derived meshes, metrics and selected 2-D MRI slices (permitted by CC0); raw DICOM/NRRD **not** committed (size) |
| OpenCap public example session 7272a71a-e70a-4794-a253-39e11cb7542c (trial `squats`), opencap.ai | cross-subject motion source | Publicly shared session; no explicit data license | Only derived joint-angle trajectories (with attribution); no videos, no markers |
| Sanchez O., Sotelo J., *EMG dataset in Lower Limb*, UCI ML Repository, 2014, doi:10.24432/C5ZW3P | measured sEMG + goniometer (cross-subject) | CC BY 4.0 | Processed/decimated signals of one trial, with attribution |

## Models and software
| Component | Use | License |
|---|---|---|
| MuscleMap toolbox (github.com/MuscleMap/MuscleMap, commit 35a2138) | pretrained segmentation inference (run from upstream clone) | MIT |
| MuscleMap contrast-agnostic whole-body weights v1.4 (doi:10.5281/zenodo.21929873) | inference only; not redistributed | MIT |
| OpenSim 4.5.2 (opensim-org conda) | kinematics, muscle paths | Apache-2.0 |
| Rajagopal et al. 2016 full-body model (via Stansfield et al. template, github.com/katya-stanzy/thin-plate-spline_personalised_muscoloskeletal_model) | functional template | No license statement found in `opensim-models/Models/Rajagopal/README.txt` (checked 2026-12-03) and no LICENSE file in the Stansfield repository → used by reference at run time only; model files are not redistributed here |
| OpenCap processing (github.com/opencap-org/opencap-processing) | reference for data formats | Apache-2.0 |
| ArtiSynth core (github.com/artisynth/artisynth_core, commit 0c5c573) | FEM simulation | BSD-2-Clause |
| Gmsh 4.13 (pip `gmsh`) | tetrahedral meshing | GPL-2.0-or-later (with linking exception); used as a separately installed tool, not linked into MIM-DT code |
| dcm2niix | DICOM→NIfTI | BSD-style (see upstream) |
| VTK / PyVista, NumPy, SciPy, nibabel, pynrrd, trimesh, MONAI, PyTorch | processing | BSD / MIT / Apache (upstream) |
| Three.js, Vite, TypeScript (web) | web demo (bundled at build time) | MIT / MIT / Apache-2.0 |
