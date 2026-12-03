# Data availability report (verified 2026-12-03)

| Data | Source / version | Licence | Same subject as MRI? | Used as | Published here |
|---|---|---|---|---|---|
| Lower-limb MRI, 7 DICOM series (6 distinct; W ≡ FS), stitched NRRD | UM Dataverse doi:10.22452/RD/5T6TZ7 v1.2 (MD5 verified) | CC0 1.0 | — (the subject) | anatomy, segmentation input | 2-D slices (PNG) only |
| Reference segmentation: 67 segments (3-layer seg.nrrd) + 65-label map | same | CC0 | yes | reference anatomy, benchmark | derived meshes (GLB) |
| 67 STL parts (13 bones, 4 cartilage, 5 ligaments, 42 muscles, 1 meniscus, 2 tendons) | same | CC0 | yes | independent surface target | no (re-downloadable) |
| OpenCap session 7272a71a, trial `squats`: marker .trc, IK .mot (60 Hz), scaled model | api.opencap.ai (public) | no explicit data licence | **no** | motion (cross-subject) | derived joint angles / body transforms only |
| OpenCap raw videos / calibration | calibration trial status `error` | — | no | not usable for video re-inference | no |
| UCI EMG Lower Limb: RF/BF/VM/ST sEMG 1 kHz + goniometer, 22 subjects | doi:10.24432/C5ZW3P | CC BY 4.0 | **no** | EMG + knee angle (cross-subject) | processed signals of subject N1 (attributed) |
| Stansfield worked example (MRI + static C3D) | GitHub, no licence file | unspecified | no | method reference only | no |
| Stansfield EMG / dynamic trials | "available upon request" | — | — | **not public** — not requested/bypassed | — |

Missing for a fully individualized twin: same-session video/mocap, sEMG of the VL with MVC, dynamometry,
ultrasound, DTI, multi-pose MRI (see `limitations_and_future_work.md`). Machine-readable provenance:
`data/manifest.json`; provenance categories propagate to the web UI.
