# Data provenance of the public website and repository assets

Every asset under `web/public/demo-data/` is derived from the sources below by the listed script. Raw DICOM/NRRD,
OpenCap videos/markers, third-party model weights and the personalized `.osim` file are **not** published.
Machine-readable dataset provenance: `data/manifest.json`.

| Asset (web/public/demo-data/…) | Origin | Produced by | Provenance label | Licence / redistribution |
|---|---|---|---|---|
| `anatomy/reference.glb` | UM MRI case, published expert segmentation (doi:10.22452/RD/5T6TZ7, v1.2) | `scripts/04_reconstruct_meshes.py` → `06_export_web_anatomy.py` | reference annotation → image-derived surfaces | CC0 → derived meshes published |
| `anatomy/predicted.glb` | MuscleMap v1.4 prediction on the same MRI | `02` → `04` → `06` | predicted (model-inferred) | CC0 data, MIT model; derived meshes published |
| `mri/*.png` | Dixon-water MRI slices + reference / predicted / error overlays | `06_export_web_anatomy.py` | measured (MRI), reference annotation, predicted | CC0 |
| `motion/opencap_squats.json` | OpenCap public session 7272a71a, trial `squats` (processed IK) | `07_opensim_personalize_motion.py` → `11_export_web_dynamic.py` | measured motion of another person, cross-subject transfer | derived joint angles / transforms only, attributed |
| `motion/uci_seated_extension.json` | UCI EMG dataset subject N1 goniometer | `07` → `11` | measured, cross-subject transfer | CC BY 4.0, attributed |
| `signals/emg_uci_n1_seated.json` | UCI sEMG subject N1 (RF, BF, VM, ST) | `10_emg_activation.py` | measured EMG → computed excitation/activation; cross-subject | CC BY 4.0, attributed |
| `deformation/vl_surface.json`, `geometric_*.bin`, `geometric_knee.bin` | VL simulation surface from the reference labels; Model A | `08b`, `09_geometric_deformation.py`, `11` | simulated (geometric), precomputed, not independently validated | derived, published |
| `deformation/fem_states.bin`, `deform_lab.json` | ArtiSynth FEM states (25 converged; 3 failed runs listed) | `08c`–`08e`, `11` | simulated (FEM), precomputed, not independently validated | derived, published |
| `deformation/lab_bones.glb` | femur + patella reference meshes | `11` | reference annotation → image-derived | CC0 |
| `teaser/*.png` | renders of the above outputs | `14_render_teaser.py` | as for the underlying assets | derived, published |
| `figures/*.png` | plots and renders of actual results | `03`, `10`, `13` | as labelled in each caption | derived, published |
| `facts.json`, `manifest.json`, `metrics/*` | metrics computed from results/ | `12_export_manifest.py` | computed | published |
| `planning.json` | planning assumptions + measured runtimes | `15_project_planning.py` | planning assumption (future), measured (runtimes) | published |

## Labels used on the website
Measured · Predicted · Reference annotation · Simulated · Cross-subject transfer · Precomputed · Interpolated (not used:
all controls snap to computed states) · Not independently validated · Planned. Synthetic demonstrations: **none** are used.

## Mismatch statement
The MRI (anatomy), the OpenCap squat (motion) and the UCI recording (EMG + knee angle) come from three different people.
Only the UCI EMG and goniometer share a clock. The website never presents these as a synchronized recording of the MRI
subject; every motion view carries a cross-subject notice.
