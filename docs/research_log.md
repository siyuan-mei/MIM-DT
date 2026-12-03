# MIM-DT research log (implementation-driven)

Format per entry: stage · research question (RQ) · assumption · method/config · expected · observed ·
evidence · root cause (confirmed / *hypothesis*) · action · before/after · limitation · future work.
Paths are relative to the repository root; `$MIMDT_DATA` = dataset root (see `env.sh`).

---

## E01 — 2026-12-03 · P0 environment audit · infrastructure
- **Assumption:** a standard Python/conda setup in the project workspace is acceptable.
- **Observed:** the `/hnvme` workspace has ~54 K of a 61 K-file soft quota already used
  (`shownicerquota.pl`); a conda env or `node_modules` (10⁴–10⁵ files) would exceed it.
  No host `pip`, `java`, `node`; Apptainer 1.5.5 available; `gh` authenticated (HTTPS); SSH key not
  authorized for this repo (not needed).
- **Decision:** every runtime is a single-file SIF image (`environments/*.def`) built on the frontend
  (documented NHR@FAU practice) from the RRZE DockerHub mirror. Extracted data, external clones,
  caches and `node_modules` go to `$WORK/mimdt` (5 M-inode quota). Raw datasets stay zipped.
- **Problems hit while building:**
  1. `pip` ResolutionImpossible in the imaging image — `fast-simplification==0.1.9` conflicts with the
     NumPy 1.24 pin that MuscleMap requires. *Fix:* dropped it; mesh decimation uses VTK
     `vtkQuadricDecimation` instead (one fewer dependency).
  2. OpenSim (conda) image: Apptainer's injected `fakeroot` daemon failed to start
     (`fakeroot: error while starting the 'faked' daemon`). The conda build needs no root, so the image
     is built with `--ignore-fakeroot-command`. The apt-based images built fine with fakeroot.
- **Result (verified by `apptainer exec` version probes):** imaging (Py 3.11.9, torch 2.4.1+cu121,
  MONAI 1.3.2, VTK 9.3.1, PyVista 0.44.2, gmsh 4.13.1, SimpleITK 2.4.0, dcm2niix v1.0.20250505),
  OpenSim 4.5.2 (Py 3.11.18), ArtiSynth `0c5c573d` + OpenJDK 17 (Pardiso, TetGen JNI present),
  Node 20.18.1. Image SHA-256 sums stored next to each SIF.

## E02 — 2026-12-03 · P1 data audit · RQ1, RQ2
- **Assumption (from task brief):** UM dataset contains DICOM, segmentation, 67 STL parts, CC0.
- **Verified via Dataverse API:** v1.2 released 2026-05-06, license CC0 1.0, 4 files; all MD5 sums
  match the API metadata. STL archive: 67 parts = 13 bones, 4 cartilage, 5 ligaments, 42 muscles,
  1 meniscus, 2 tendons (matches readme).
- **Discrepancies found:**
  - readme lists 7 sequences; DICOM.zip has 7 folders, but the folder names say "RT … L-LIMB" for 4 of
    them ("RT" = right, "L-LIMB" = lower limb) — laterality must be checked from coordinates, not names.
  - `Segmentation-label.nrrd` holds only 65 labels: quadriceps tendon and patellar ligament are absent.
    They exist in the 3-layer `Segmentation.seg.nrrd` (67 segments) and as STL. → the lossless reference
    is the `.seg.nrrd`, not the flat labelmap.
  - The reference label grid (420×923×176, 1.154×1.154×1.2 mm, LPS) coincides exactly with the stitched
    `108 T1 SAG VIBE DIXON_W` volume → reference labels were drawn on the Dixon water image.
  - STL files are written by 3D Slicer with header `SPACE=LPS`.
- **Same-subject multimodal data:** none. Stansfield et al. worked example contains MRI + a *static*
  C3D/TRC of a different person; EMG/dynamic trials "available upon request" (not public). The
  repository has no LICENSE file → used as methodological reference only, not redistributed.
- **Motion source:** OpenCap public session `7272a71a…` (trial `squats`, status done) exposes processed
  marker `.trc`, IK `.mot` (60 Hz, degrees), scaled `LaiUhlrich2022` model. The calibration trial of that
  session has status `error`, so camera extrinsics are unavailable → raw-video re-inference cannot be
  reproduced; processed data are used. No EMG in OpenCap public sessions.
- **EMG source:** UCI "EMG dataset in Lower Limb" (CC BY 4.0): RF, BF, VM, ST sEMG (mV, 1 kHz) + knee
  goniometer (50 Hz, upsampled to 1 kHz) recorded *synchronously*. No VL channel, no MVC trials.
  The archive is RAR; Helma has no unrar → extracted via system `libarchive` through `ctypes`
  (`scripts/extract_archive_libarchive.py`). Binary Biometrics `.log` duplicates use an unsupported RAR
  filter; the documented `.txt` exports were extracted completely (66 files).
- **Consequence:** V1.0 is a *one-anatomy, cross-subject-driven* twin. Motion and EMG are labeled
  `cross_subject_transfer` everywhere.

## E03 — 2026-12-03 · P2 MuscleMap label audit · RQ1.1
- **Assumption:** MuscleMap README label list = model label semantics.
- **Observed:** model weights v1.4 (Zenodo 10.5281/zenodo.21929873, MIT, md5 910b722a…) JSON defines
  label 8192 as **"extensor digitorum / hallucis longus"** whereas the README lists "Extensor Digitorum
  Longus". Label 6152 is **ilium only** while the reference "Hip" segment is the whole hemipelvis.
  Label 6222 merges gemelli + quadratus femoris (3 reference segments). Plantaris (8222) has no
  reference annotation. No tendon/ligament/cartilage labels exist.
- **Action:** mapping table (`configs/anatomy_mapping.csv`) holds one row per reference structure plus
  explicit `eval_group` rows (`grp_edl_ehl`, `grp_gemelli_quadratus_femoris`); partial-overlap (pelvis)
  and reference-missing (plantaris) structures are excluded from Dice and reported as such.
- **Model architecture (from JSON):** 2-D residual UNet, 114 output channels, slice-wise inference after
  RAS reorientation and 1 mm in-plane resampling (`pix_dim [1,1,-1]`).
