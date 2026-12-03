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

## E04 — 2026-12-03 · P1 ingestion & geometric verification · RQ1.1, RQ1.4 (Slurm 1532249, 5 min, 18.2 GiB)
- **Method:** `scripts/01_ingest_um.py` — dcm2niix (v1.0.20250505) per DICOM series; voxel-exact comparison
  with the dataset's stitched NRRDs through the affine relation (must be a signed permutation + integer
  shift); lossless decoding of the 3-layer `.seg.nrrd`; anatomical laterality checks in LPS.
- **Observed:**
  - All 7 series convert; each NIfTI equals its stitched NRRD voxel-for-voxel (identical fraction 1.000,
    index relation = flip of the S–I axis + shift). No resampling anywhere in ingestion.
  - `DIXON_W` and `DIXON FS` NIfTIs are **byte-identical** (same MD5) → 6 distinct contrasts, not 7.
  - DICOM headers are re-exports, not scanner originals: `Modality=CT`, `ImageType=…AXIAL`, manufacturer
    empty, no TR/TE/field strength → acquisition parameters cannot be verified from the files.
  - Reference: 67 segments, 3 overlapping layers, mapped exactly onto the Dixon-W grid; 480 voxels lie in
    more than one segment (largest pair femur|vastus medialis, 63 voxels); 100 pelvis voxels fall outside
    the primary grid (1 extra superior slice in the `.seg.nrrd`).
  - The two published reference versions disagree: flat `Segmentation-label.nrrd` vs `.seg.nrrd` median
    Dice 0.956; thin structures far lower (ACL 0.50, PCL 0.62, MCL 0.67, LCL 0.70, menisci 0.72).
    *Interpretation:* this is an empirical floor for "reference uncertainty"; automatic-vs-reference Dice
    for thin structures cannot be interpreted at better than this level. `.seg.nrrd` is used as reference
    because it matches the published STL (femur 397.3 vs 397.8 mL).
  - Laterality: fibula lateral (more negative L) to tibia, patella anterior to femur, femur at L < 0,
    DICOM `PatientPosition=HFS` → right limb confirmed from physical coordinates and anatomy.
  - STL header `SPACE=LPS`; femur STL bounding box within 0.8 mm of the labelmap.

## E05 — 2026-12-03 · P2 MuscleMap failure analysis and fix · RQ1.1, RQ1.3 (Slurm 1532295 → 1532347)
- **Initial run (v0):** MuscleMap v1.4 on the native Dixon-W NIfTI: mean Dice 0.53, median HD95 39.7 mm;
  vastus lateralis predicted volume 104 mL vs 717 mL reference. Surprisingly, the *degraded* copy scored
  better (mean Dice 0.81).
- **Hypothesis 1 (laterality confusion in a single-leg FOV):** refuted — left-side labels total < 2 mL.
- **Diagnosis:** label confusion for reference VL voxels: 90.5 % predicted background (native) vs 9.5 %
  (degraded). Overlays show a straight cut through the axial cross-section.
- **Confirmed root cause (code inspection):** `mm_util.run_inference()` splits the volume into chunks along
  the *last stored voxel axis* (`_write_temp_chunk: dataobj[..., start:end]`) **before** reorienting to RAS,
  i.e. it assumes axially stored input. Our NIfTI is stored sagittally (axis codes P,S,R; 176 slices
  along R). With the auto chunk size (59) each chunk was a 71-mm sagittal slab, so every axial slice the 2-D
  network saw was a truncated cross-section. The degraded image had only 70 R–L slices → one chunk → it
  worked by accident.
- **Fix:** lossless reorientation of every input to canonical RAS storage (`nib.as_closest_canonical`,
  permutation/flip only) before inference. v0 outputs and metrics are preserved
  (`processed_v1/pred/v0_sagittal_storage_order/`, `results/metrics/*_v0_sagittal_storage_FAILED.*`).
- **Lesson for RQ1:** pretrained-model "failure" on a new site can be an *interface* failure (data
  layout assumptions), not a model-capacity failure. Upstream issue worth reporting to MuscleMap.
- Runtime (H100): 48 s native inference, 6 s degraded; reported peak GPU memory ~90 GiB is caused by the
  `-c auto` heuristic that sizes chunks to fill free memory, not by a model requirement.
