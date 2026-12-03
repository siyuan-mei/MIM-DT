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

## E06 — 2026-12-03 · P2 after the fix · RQ1.1, RQ1.3 (Slurm 1532353, bench 1532354)
- **Result:** MuscleMap v1.4 on canonical-RAS Dixon water: mean Dice **0.838** (median 0.855; muscles 0.833,
  bones 0.886), median HD95 5.9 mm, median ASSD 1.7 mm, median |RVE| 9.4 % over 38 scored structures.
  Primary muscle VL: Dice 0.917, HD95 5.8 mm. Lowest: obturator internus 0.70, gemelli+QF group 0.71,
  FDL 0.72, adductor brevis 0.73, popliteus 0.74.
- **Robustness experiment** (PSF broadening + 2.31×2.31×3.0 mm sampling): mean Dice 0.807 (−0.031).
  Loss correlates with structure size (Spearman ρ = −0.39, p = 0.015): piriformis −0.074, patella −0.061,
  gracilis −0.059 vs gluteus maximus −0.013, adductor magnus −0.008. In-phase contrast: 0.805.
- **Interpretation:** at this resolution the dominant errors are at thin/deep structures and inter-muscle
  boundaries; given the published reference self-agreement (median 0.956), the automatic result is
  within ~0.1 Dice of the annotation uncertainty for large muscles.
- A first mesh run applied the reference affine to predictions stored on the RAS grid (757 mm offsets);
  fixed by a shared lossless grid-mapping helper (`io_medical.labels_on_reference_grid`).

## E07 — 2026-12-03 · P3 surface reconstruction · RQ1.2, RQ1.4 (Slurm 1532355/1532371)
- Flying Edges + windowed-sinc (20 it., passband 0.1): 67/67 reference meshes and 40/40 predicted meshes
  watertight; median distance to the published STL 0.09 mm (raw, unsmoothed: 0.17 mm) → the published STL
  were produced by an equivalent label→surface pipeline; this is a *consistency* check, not an
  independent anatomical validation. Mesh vs voxel volume −0.6 % (median).
- Multi-component structures in the *reference* labels (phalanges 14, tibialis anterior 13, FDL 6, …)
  are kept as annotated (no hole filling or component removal).
- Penetration (fraction of vertices of A inside B): VL→VI 2.4 % (MIM-DT mesh) vs 9.6 % (published STL).

## E08 — 2026-12-03 · P4 functional personalization · RQ2.1, RQ2.4 (Slurm 1532356 → 1532428)
- **Problem 1:** tibia similarity scale 1.12 although knee–ankle distance implies ~0.96; ICP hit the
  iteration cap (HD95 22 mm). *Root cause:* scale drift of free-scale trimmed ICP from a poor local
  minimum. *Fix:* rigid stage at the length-based scale, then similarity; ±20° multi-start about the long
  axis; selection by symmetric distance. (A first attempt multiplied the initial scale by 1000 twice —
  caught by the implausible output and fixed.)
- **Result:** scales pelvis 0.958, femur 0.976, tibia 0.985, patella 0.869, talus 1.155, calcaneus 0.979;
  similarity mean surface distance 1.6–3.1 mm → TPS 0.6–1.3 mm; TPS hold-out error 0.2–1.4 mm.
  Independent landmarks: HJC 9.7 mm (femur reg.) / 11.2 mm (pelvis reg.) from the femoral-head sphere fit
  (r = 22.0 mm, residual 0.64 mm) → HJC replaced by the image-derived value; knee 5.4 mm; ankle 4.2 mm.
- **MRI-pose fit, problem 2:** a joint least-squares fit over all bodies produced hip rotation −27° and a
  25° femur error — dragged by the foot (tibia→talus relative rotation 42° incl. ~21° axial, not
  representable by the ankle pin joint). *Fix:* proximal→distal hierarchical fit within coordinate ranges.
  Result: pelvis/femur exact; tibia 8.0 mm / 11.9° (axial rotation not representable by the 1-DOF knee);
  patella 14 mm / 21° (check, not fitted); foot > 30 mm → foot joint model/registration unreliable.
- MRI pose: hip −4.8° flexion, −5.6° adduction, −2.5° rotation, knee 0°, ankle −23.7° (plantarflexed).
- Personalized vs scaled-generic VL MTU length differs by only 1.7 mm (max 2.1 mm); VL MTU 290 → 343 mm
  for 0 → 90° knee flexion; knee-extension moment arm 39 → 19 mm.

## E09 — 2026-12-03 · P5 motion · RQ2.3 (Slurm 1532446)
- OpenSim IK (opencap-core `Setup_IK_shoulder.xml`, published scaled model) on the published marker file
  reproduces the published OpenCap IK with ≤0.33° RMSE (198 frames, 3.9 s). Category B (reproducibility).
- Raw-video re-inference not possible: calibration trial of the public session has status `error`.
- Transfer: joint angles of the squat (other subject, 1.96 m) applied to the MRI-personalized model; pelvis
  translation fixed at the MRI-pose position. Seated-extension sequence: UCI goniometer → knee angle,
  hip 90° (protocol assumption).

## E10 — 2026-12-03 · P6 EMG → activation · RQ2.2 (Slurm 1532494 → 1532509)
- Knee goniometer 20.7–75.2°; VM 28 µV RMS, RF 18 µV, BF/ST ≈ 3 µV (noise level, antagonists inactive).
- Median power frequency exactly at 60 Hz for the noise-level channels → **mains interference**
  (Colombia, 60 Hz): PSD peak/neighbour ratio 37 (RF), 38 (VM), 123 (BF), 366 (ST) → IIR notch at
  60/120/180 Hz applied by an explicit rule.
- Correlation with knee *velocity* was a poor descriptor (activation also holds the shank against gravity);
  correlation with the seated gravitational demand cos(knee): r = 0.73 at zero lag, max 0.83 with demand
  lagging activation by 290 ms. Descriptive plausibility only.
- Sensitivity: τ_act/τ_deact (10/40, 20/60 ms) change activation by ≤0.03 (max abs); τ_deact = 100 ms by
  0.10; envelope cutoff 10 Hz by 0.29 → the envelope cutoff dominates activation uncertainty.

## E11 — 2026-12-03 · P7 geometric model · RQ3.1, RQ3.3 (Slurm 1532463 → 1532487)
- **Problem:** first version attached the distal VL region rigidly to the patella frame → 168 mm vertex
  displacement and line-of-action stretch 1.51 at 120° (vs. +18 % OpenSim MTU length at 90°).
  *Root cause:* the quadriceps tendon does not rotate with the patella. *Fix:* line-of-action-driven
  distal boundary (`src/mimdt/boundary.py`), shared by Model A and B.
- **Result:** volume error 0 (exact constraint) vs up to +14 % for skinning alone; attachment residuals 0;
  no flipped triangles; ≤0.7 % vertices inside the femur; 6 ms/frame (Python); stretch 1.18 at 90–100°.

## E12 — 2026-12-03 · P8 FEM · RQ3 (Slurm 1532369/1532415/1532432 beam; 1532488 VL; 1532567 retry)
- **Beam verification:** isometric reaction within 0.4 % of σ·a·A (a = 0.1…1.0); proximal/distal
  reactions balance; mesh refinement converges (59.51 → 59.88 N). Volume error ∝ 1/κ (8.6 % at
  κ = 5·10⁵ Pa). Unloaded (traction-free) activation inverts elements; per-node springs also inverted at
  a ≥ 0.25 → a rigid aponeurosis plate with springs works for all a (force = k·Δx exactly; bulge
  0.07 → 0.67 mm with activation).
- **VL:** c10 = 500 Pa needs dt = 2 ms (diverges at 10 ms); c10 = 5 kPa is time-step independent.
  Fixed pose: tendon force 36 → 435 N for a = 0.05 → 0.75, |ΔV/V| ≤ 0.44 %, quasi-static
  (node speed ≤ 6·10⁻¹⁰ m/s). Max displacement 23–51 mm even at low activation.
- **Failures:** a = 1.0 diverged (element #3447 inverts); one bounded retry (dt 1 ms, 2 s ramp) failed at
  the same element. *Hypothesis 1* (ill-conditioned Laplacian fibre direction) **refuted**: fibre is
  tangential (77° to the face normal) and coherent with neighbours (|cos| ≥ 0.97). *Supported
  hypothesis:* the element lies in a region with very low |∇u| (2nd percentile), i.e. far from both
  attachment patches, where active fibres are anchored only through the very soft matrix — the isolated
  muscle is under-constrained (no aponeurosis sheet, fascia lata/ITB or neighbour contact). This also
  explains the large displacements. Not pursued further in V1.0 (requires a modelling change).
- Mesh sensitivity: interior hmax 10 mm diverged at a = 0.2 (149 inverted); 4 mm converged.
- Knee sweeps (0 → 90° in 6 s): passive tendon force 13 → 44 N (30 → 90°); a = 0.2: 155 → 177 N; femur
  contact engages only at ≥ 80°. Geometric vs FEM passive difference RMS 2.8 mm (10°) → 12.3 mm (90°).
- Evidence category B (numerical) only; no in-vivo deformation data exist for this subject.

## E13 — 2026-12-03 · P9 website and infrastructure
- `$WORK` (`/home/woody`) is not mounted on h100 nodes (job 1532275) → GPU jobs stage code+weights from a
  workspace tar into `$TMPDIR`; on CPU nodes autofs needs a host-side access before `apptainer exec`.
- VTK 9.3 wheels lack runtime OSMesa → `mimdt-imaging-v2` adds xvfb (identical Python pins).
- Web assets: 2.9 MB to the first interactive view, 15.8 MB total; 161 k triangles initial scene; max
  web-vs-scientific mesh deviation 0.09 mm.

## E14 — 2026-12-03 · P9 deployment
- Pushing `.github/workflows/*` was rejected: the available GitHub OAuth token has scopes `repo, gist, read:org`
  but not `workflow`. No new token was created (not authorized). Workflows are kept on local branch
  `ci-workflows` (commit f62ecae).
- Fallback (documented): the Helma-built, tested `dist/` was pushed to branch `gh-pages` and Pages switched from
  `workflow` to branch source (`legacy`, gh-pages:/). Pages build: `built` (28.7 s).
- Live verification: all assets HTTP 200 under `/MIM-DT/`; Playwright e2e test against the public URL passed
  (job 1532657; 8.25 MB transferred, no console errors, no failed requests).
- Offline package published as release `v1.0.0-poc` (11.6 MB tar.gz).
- Later the same day the token received the `workflow` scope (device flow); workflows merged into `main` (606a224), Pages source
  switched back to GitHub Actions; `tests` (28 s) and `deploy-pages` (7 min 45 s, incl. Playwright e2e) succeeded. The `gh-pages` branch is now unused.

## E15 — 2026-12-03 · V2 website: product demo, research proposal, technical documentation (Slurm 1533097, 1533109)
- **Audit and classification.** Every displayed claim was assigned one evidence class: *Implemented and evaluated*,
  *Implemented but not independently validated*, *Blocked by missing conditions*, or *Planned*. These labels are
  shown in the metric tables of sections 1–4. All numbers come from `facts.json` (`scripts/12_export_manifest.py`),
  which is computed from `results/`; no value is typed into the page by hand.
- **Restructure.** The single page was replaced by three Vite entry points: `/` (sections 0–5), `/proposal/`
  (r0–r8) and `/docs/` (document list, traceability table, quantitative tables). `report.html` redirects to
  `docs/`, and legacy anchors (`#validation` and similar) redirect to the new sections.
- **New computed signals.** These are needed for the RQ2 charts:
  - Script 07 exports per-muscle MTU length and knee/hip moment arms (OpenSim `computeMomentArm`) for every
    mapped muscle.
  - Script 10 exports the full EMG chain (raw → band-pass → envelope → excitation → activation).
  - Muscle force is shown as *not computed*: no MVC and no joint-moment reference are available.
- **Bilingual.** English and Simplified Chinese dictionaries are kept at key parity, which a unit test checks.
  Switching language re-renders text only: camera, sequence, time, selection, tab and lab state stay unchanged,
  and the e2e test asserts snapshot equality. The choice persists across pages through `localStorage`.
- **Project planning.** `scripts/15_project_planning.py` produces the data and annotation budget, the 12-week PoC
  plan (P0–P7, critical path, external dependency), the resource table and a low/expected/high budget. All of
  these are planning assumptions with explicit formulas (`docs/project_management.md`). Compute figures are
  extrapolated from the measured runtimes.
- **Fixes found by screenshot inspection:**
  - The per-structure Dice figure had a clipped title and a legend covering a row. `03 --figures-only` now
    replots it from the existing CSV, with unchanged data.
  - The twin camera now reframes on sequence change, because the seated pose left the view. A language switch
    does not move the camera.
  - The e2e init script now clears the stored language once per tab. Before, it reset the language on every
    navigation, which hid cross-page persistence.
  - A 43 px horizontal overflow on mobile came from grid children without `min-width: 0`.
- **Performance** (headless Chromium + SwiftShader on a Helma CPU node, so *not* an integrated-GPU measurement):
  see `results/metrics/web_perf.json` and `docs/web_demo.md`.
- **Deployment:** commit `dfb8115`. GitHub Actions `deploy-pages` (run 47054641156) and `tests` (run 47054641238) both
  succeeded. `/`, `/proposal/`, `/docs/`, `/report.html` and the data files return HTTP 200, and
  `demo-data/build-info.json` reports `dfb8115`. The live Playwright e2e passed 3/3 (job 1533123, log `results/metrics/web_e2e_deployed_log.txt`).

## E16 — 2026-12-03 · V3 audit of the deformation export chain (`scripts/16_audit_deformation_export.py`)
Starting point `f40f0d0`. Followed the bytes from the solver to the renderer, recomputing from the current assets.
- **Mesh identity is correct:**
  - The web VL surface equals FEM `nodes[surface_to_fem]` mapped to the femur frame (max mismatch 5·10⁻⁵ mm).
  - The triangles are identical.
  - `fem_states.bin` holds absolute femur-frame positions in metres (the rest state equals V0 to 7·10⁻⁵ mm).
  - The Model A `.bin` files hold int16 displacements from V0.
- **The V1 state grid** has 25 states: at 0° knee, a ∈ {0, .05, .1, .2, .3, .5, .75}; at 10–90°, a ∈ {0, .2}.
  - 284 of 765 UCI samples lie outside it (knee 20.7–75.2°, a up to 0.98).
  - So no rectangular (knee × activation) interpolation was built.
- **Readback** at 0°, a = 0 vs a = 0.75, after the best proper rigid fit (det R = +1, no scale):
  - residual RMS 19.68 mm (p95 29.4 mm), on top of 4.8° rotation and 23.7 mm translation;
  - ΔV +0.442 %, det F 0.410–1.627, no inverted elements.
- **Root causes of the disconnect:**
  1. The homepage animated the VL only with geometric Model A, while the FEM existed only as separate states in the lab. Non-VL soft tissue followed one bone, and the rigid ghost was on by default.
  2. Every activated or flexed V1 FEM state penetrates the vastus intermedius (4.6–14.6 mm) and the femur (up to 8.7 mm). The isolated muscle had no neighbour interface, so the large "deformation" was largely the VL sinking through VI.
  3. The element det F extremes come with ArtiSynth's soft incompressibility `AUTO`, which uses nodal-averaged volume for linear tets. Element J alone is therefore not a volume measure; nodal J is reported from now on.
- **Export bug found and fixed:** the clip exporter accepted partial frames of a failed run. Clips are now exported only from COMPLETED runs.

## E17 — 2026-12-03 · Trajectory-driven FEM, UCI seated extension (Slurm 1534244, 1534280, 1534296, 1534339)
- **Driver:** `VLFemTrajectory` (new ArtiSynth model) reads rows of (t, knee, a). Phases:
  1. pre-roll of 1.5 s (knee 0 → q(0), a = 0);
  2. settle of 0.5 s (a 0 → a(0));
  3. the recorded trace at 50 Hz (UCI N1: goniometer + VM activation on one device clock; the VM signal stands in for VL).
- **Activation semantics:** a(t) from script 10 is already filtered by first-order activation dynamics. ArtiSynth FEM muscle bundles have no excitation dynamics, so a(t) is passed directly as the bundle excitation and the filter is applied once.
- **Main model M3:**
  - geometry, fibres and attachments as in V1;
  - frictionless compliant contact with the femur and VI (1·10⁻⁵ m/N, 10 N·s/m);
  - c10 = 5 kPa (10× V1), κ = 10⁷ Pa, k_tendon = 2·10⁵ N/m, dt = 2 ms.
- **Representative cycle** (trial t = 11.28–13.46 s; peak a = 0.973, the median-amplitude contraction):
  - completed, as did its activation-off control;
  - pose-matched, rigid-aligned active vs passive difference: up to 16.5 mm RMS (at knee 26.6°, a = 0.92), back to 3.0 mm at the end of the cycle;
  - tendon force 135–641 N active vs 103–213 N passive.
- **Full usable trace** (15.3 s, four contractions):
  - completed active and passive;
  - active vs passive difference up to 15.9 mm RMS;
  - active: nodal J 0.82–1.30, element det F ≥ 0.035 (element 8740, t = 10.34 s, close to inversion), global |ΔV| ≤ 0.7 %.
- **Loading vs unloading:** 19 frame pairs matched in knee (< 1°) and a (< 0.02) but with opposite da/dt differ by a median of 0.39 mm (max 1.13 mm). A quasi-static (knee, a) lookup would represent this trajectory to about 1 mm under the present damping.
- **Variants, with loads unchanged:**
  - M1 (hard contact) failed in every run with knee motion beyond about 21°: passive pre-roll inversion, e.g. element 10108 at knee 47.6°, with Pardiso perturbed pivots. It completed only the static 25° cases.
  - M2 (compliant contact, original c10 = 500 Pa) completed the cycle (element det F ≥ 0.19).
  - B0 (V1 boundary conditions) completed the cycle but penetrated VI by up to 15.0 mm.
- **Run times:** solver wall time 127 s (cycle) and 491 s (full trace) with 4 solver threads; offline export a few seconds; browser playback measured separately (E21).

## E18 — 2026-12-03 · OpenCap squat, passive (no EMG exists for this trial)
- **First run** (M3, dt = 2 ms): failed at τ = 2.068 s (knee 35.7°, ascent at about 225°/s). Element 624 inverted, with min J dropping from 0.59 to −0.27 within one 16.7 ms frame.
- **Single bounded retry** at dt = 1 ms: completed (197 frames).
  - Passive tendon force reached 83–955 N.
  - VI penetration ≤ 4.5 mm at deep flexion (compliant contact).
- **Interpretation:** the large passive force is tension induced by contact as the VL wraps over the rigid VI obstacle. It is not validated (see E19).

## E19 — 2026-12-03 · Attachments and anatomical interfaces (`scripts/08f_prepare_fem_trajectories.py`, figure `fem_attachment_patches_mri.png`)
- **Patch extent:** the proximal patch (2.5 mm contact proxy) is 43 surface vertices (2.9 %) at 79–97 % of VL height. It sits on the trochanteric region, 92 mm from the TPS-warped OpenSim VL origin P1. The distal patch is 23 vertices (1.5 %) at 12–24 % height.
- **Interfaces:** 33 % of the VL surface lies within 1.5 mm of VI over the whole length, but only 33 vertices are within 1.5 mm of the femur. VL reaches the femur only proximally.
- **Origin-strip variant** (anatomical prior: VL within 10 mm of the femur at 45–97 % height): adds only vertices at 76–97 %, because VI lies between VL and femur below that. It changes the shape by 1.6 mm RMS and was not adopted.
- **Initial overlap:** 102 VL rest vertices lay inside VI (≤ 0.36 mm, segmentation partial volume). VI was moved ≤ 1.05 mm along the VL normal, leaving 5 vertices inside (≤ 0.16 mm).
- **Boundary-condition comparison** at constant load (knee 25°, a = 0.4 / 0.9):
  - VI penetration drops from 11.6–12.9 mm without contact to ≤ 0.99 mm (compliant) or 0.03 mm (hard).
  - Contact changes the shape by 7.4–8.4 mm RMS.
  - Tendon force at a = 0.4 rises from 286 to 353 N (compliant) and to 458 N (hard).
  - Hard contact with c10 = 500 Pa inverts 302 elements at activation onset; the failing elements are distal (4–15 % height) next to VI and the distal plate.
- **Sliding:** during the UCI cycle, VL vertices within 1 mm of VI accumulate a median tangential path of 17 mm (p95 63 mm) active vs 7.6 mm passive. Normal separation is held by contact (penetration ≤ 2.0 mm). This is sliding against a passive rigid obstacle, not deformable VL–VI coupling.
- **Passive tension with contact:** 168 N at knee 25° (M3), 343 N with hard contact, vs about 13 N in V1 at 30°. It comes from the rigid VI obstacle plus the line-of-action distal target, and is not validated.
- **Not done in this revision:** deformable VI coupling (a VI FEM with its own attachments).

## E20 — 2026-12-03 · Local mechanics of M3 (`scripts/18_fem_trajectory_analysis.py`, `scripts/18b_fem_convergence.py`)
- **Volume:**
  - global |ΔV| ≤ 0.67 % (cycle) and ≤ 0.7 % (full trace);
  - nodal J 0.90–1.29 (cycle); 3.1 % of the volume has element |J − 1| > 5 % at the peak;
  - element det F 0.18–2.0. Element-level extremes alongside near-constant nodal volumes are the signature of nodal soft incompressibility. *V4 correction (E25): `getSoftIncompMethod()` reports ELEMENT soft incompressibility for these models; the low-J elements sit at the rigid distal-plate edge (strain concentration), see E25.*
- **Fibres:** fibre stretch λ_f = |F f₀| median 0.84–1.09 over the active cycle and 0.83 for static a = 0.9. The median current fibre angle to the line of action is 8.8–12.8° (rest 12.2°). The Laplace field f₀ is a rule-based prior.
- **Mid-belly cross-section** (femur-frame height 50 %):
  - knee 25°, a 0 → 0.9: CSA 27.6 → 31.0 cm², thickness 46.0 → 51.8 mm, shape 16.1 mm RMS;
  - two postures at matched a = 0.4 (25° vs 70°): CSA 30.4 vs 29.0 cm², 8.5 mm RMS (attachment 12.3, belly 8.3).
- **Boundary residuals:** proximal ≤ 1·10⁻⁵ mm; distal plate rigid ≤ 2·10⁻⁵ mm.
- **Force balance:** with the logged conventions, prox_R + tendon_F + contact = 0. The residual is ≤ 0.7 % of tendon force in static runs and ≤ 15 % in the dynamic cycle (inertia and damping not in the balance).
- **Convergence:**
  - dt 1 ms vs 2 ms: surface RMS ≤ 0.28 mm, tendon force transient ≤ 14 %, final force equal;
  - interior mesh 4 mm (31,879 tets) vs 6 mm (10,855 tets): surface RMS 1.3 mm, tendon force 3.5 %.

## E21 — 2026-12-03 · Browser consumption checks (Playwright `demo.spec.ts`, Slurm 1534497, final 1534549)
- **Readback through the ordinary homepage path:** drawn VL vertices, after undoing the renderer's femur transform once, equal the decoded exported frame to 1.6–2.0·10⁻⁷ m (at frames of a = 0.08 and 0.97).
- **Negative controls, all detected:**
  - not undoing the transform: 0.30–0.36 m;
  - undoing it twice (a duplicated parent): 0.30–0.36 m;
  - a synthetic 1°/1 mm rigid change: 5.8–6.5 mm.
- **Active vs passive:** at the same frame the bones are identical (|ΔM| < 10⁻⁹) and the surfaces differ by up to 31 mm.
- **UI path:** the scrub moves the cursor and the geometry together, and the keyboard controls work. The language switch leaves the snapshot unchanged.
- **Export round trip:** all five clips match the full solver mesh over every frame to ≤ 0.81 µm (int16 tolerance). Pose time alignment is exact.
- **Performance** (headless Chromium + SwiftShader software WebGL, two viewports): hero ready in 1.6 s, playback 42 fps, 8.4 MB transferred. This is not a GPU-laptop measurement.

## E22 — 2026-12-03 · Homepage, poster and video fallback (`scripts/web_capture_video.sh`)
- **Homepage:** one title, one caption and one animated result (whole limb + femur-fixed inset, q(t)/a(t) strip).
  - Controls: play/pause, scrub, rotate, active ↔ activation-off, seated extension / full trial / squat.
  - Options: rigid reference, rigid context muscles, displacement colour at 1×.
  - The anatomy explorer and FEM-state lab are retained on demand.
- **Poster and video:** rendered frame by frame by the real viewer (same assets, same camera; 55 frames at 25 fps, H.264, 51 kB; poster = peak-activation frame). Used without WebGL, when an asset fails (tested by aborting the clip binary), and under reduced motion (no autoplay).
- **Deployment (V3):** the first push (`37f3669`) failed the e2e gate of `deploy-pages` (run 47093762931), so nothing was deployed. On the runner, the Exp Logs language switch moved the entry being read by 87 px because Chinese font metrics differ. The fix in `488ae1b` anchors on the visible entry. With it, `tests` (run 47095783465) and `deploy-pages` (run 47095783568) both succeeded. `demo-data/build-info.json` reports `488ae1b`. `/`, `/proposal/`, `/logs/`, `/docs/`, `/report.html`, the clips, the video and the poster all return HTTP 200. The live Playwright suite passed 8/8 against https://siyuan-mei.github.io/MIM-DT/ (Slurm 1534679).

## E23 — 2026-12-03 · V4: historical V1 failure act_a1.0 / act_a1.0_retry (element 3447)
Detail: `docs/fem_failure_investigation.md`, `results/fem_diag/diag_summary.json`. Slurm 1537557, 1537600, 1537602, 1537604.
- **Reproduction:** exact at 4 and 16 threads. Element 3447 inverts at t = 0.042 s, excitation 0.042 (retry: excitation 0.026), long before a = 1. J(3447) jumps 1.0049 → −8.50 within one 2 ms step; 10 perturbed Pardiso pivots. 3447 is a regular element (radius ratio 0.39, 44.5 mm from the distal patch).
- **One change at a time:** local mesh improvement → fails at 8779; wider distal patch → 8148; NODAL incompressibility → 8682; c10 = 5 kPa (sensitivity only) completes but changes shape by 6.2 mm RMS; **dt 0.5 ms completes** (worst J 0.360, 0 inverted, bad volume 0) and dt 0.25 ms gives the identical hold state (0.00 mm, 553.7 N).
- **Disposition:** time-step-limited overshoot of a local snap, not a defect of element 3447. Accepted run `diag_v1_variants/V_a1.0_dt0.5ms` can fill the missing V1 a = 1.0 state (V1 itself is superseded by M3).

## E24 — 2026-12-03 · V4: coarse-mesh failure mesh_h10_a0.2 and mesh convergence (h10/h6/h4/h3)
Slurm 1537612, 1537613 (+ the matrices of E23).
- No invalid rest element and no mapping error (surface 0.0 mm; identical attachment sets). First inversion: 1–6 elements around interior node 1697; the logged count 149 is the unstable count at abort. dt 0.5 ms still fails; local improvement moves the failure to node 1690 (250 mm away).
- Hold states vs h3: V1 a = 0.2 h6 3.35 mm, h4 1.49 mm RMS; M3 static (25°, a = 0.9) h6 1.93 mm / 3.5 %, h4 1.03 mm / 0.4 %.
- **Disposition:** h10 is not a supported discretization. Forces converge at h6; surface shape needs h4 for ≈ 1 mm agreement with h3.

## E25 — 2026-12-03 · V4: deployed M3 trajectories — low-J window, contact artefacts, homepage promotion gate
Slurm 1537601, 1537814, 1538087, 1538088, 1538295, 1538411, 1538420. Gate: `results/fem_diag/promotion_gate.json` (`scripts/21_fem_promotion_gate.py`).
- **uci_full worst J 0.035 (element 8740):** reproduced (0.032); dt 1 ms 0.034; local mesh improvement 0.07–0.11; NODAL and stiffer contact fail; h4 0.331; h3 0.305 (element 74000, also at the plate); wider distal patch (model change) 0.558. A strain concentration at the edge of the rigid distal plate; not convergent under refinement (h3 passive cycle fails at element 18429 next to the plate, also at dt 1 ms).
- **Reproducibility:** a re-run of `M3_uci_full` with identical arguments differs from the deployed run by up to 4.72 mm RMS at τ 11.6–13.7 s (re-run vs dt 1 ms ≤ 1.1 mm). Affects the full-trace clips (now labelled), not the homepage pair.
- **Opencap squat:** VI penetration max 4.87 mm, 82/197 frames > 2 mm; ends wedged against the rigid VI (965 N at 0.1°). Stiffer contact fails. Clip labelled as a contact artefact.
- **Passive tendon load:** static 25°: 167.9 N with the VI vs 13.6 N without; unloaded control 2.6 vs 0.0 N; opencap up to 970 N vs ≤ 76 N. Passive forces are rigid-VI contact forces.
- **Incompressibility:** `getSoftIncompMethod()` = ELEMENT in both models (corrects E16/E20).
- **Promotion gate (declared before evaluation):** both arms J_min ≥ 0.2, 0 inverted, bad volume 0, penetration ≤ 2 mm, no integrator J < 0.15 within ±1 frame. Frame 42: active J_min 0.230 (element 5920), VI penetration 1.90 mm, VI contact 482 N, tendon 602 N; passive J_min 0.868, 1.36 mm, 186 N. 105/110 frames admissible (excluded 20–22: J < 0.2 at element 8740; 103–104: penetration 2.1–2.2 mm). The pre-declared representative frame (largest paired RMS among admissible frames) is frame 42: no re-selection. dt 1 ms changes each arm at frame 42 by ≤ 0.06 mm; on h4 the paired effect is 16.618 vs 16.487 mm (per-arm shapes move up to 4.6 mm; h4 pair 109/110 admissible, not exported).

## E26 — 2026-12-03 · V4: run integrity and sampling audit
Slurm 1538087 + srun analysis steps 1538757, 1538792. Tests: `tests/test_fem_runs.py`, `tests/test_fem_diag.py`.
- **Strict reader** `src/mimdt/fem_runs.py` (terminal COMPLETED marker, row/frame/payload/node counts, finite values, increasing time, no inverted rows, solver exceptions reject); separate labelled partial-prefix reader for failed runs. Accepts every COMPLETED run in the existing indices and rejects every FAILED one.
- **08g runner:** fresh attempt directory per launch, launcher exit code checked, COMPLETED decided by the strict reader. **VLFemTrajectory.java:** write loop over `hasRemaining`, CSV errors propagate, single marker after closing outputs (numerics unchanged).
- **Script 18:** strict reader, no trimming, extrema over every row, geometry at a labelled stride, cache keyed by matrix + tag, slip split into near-surface path vs force-bearing slip (VI median 20.8 vs 10.5 mm; corrects E19 wording), CSA only for simple loops (published values unchanged), force residual for both contact signs (R + T − C closes, R + T + C never). **18b** rejects incompatible pairs; E20 numbers reproduce (0.278 / 1.303 mm).
- **Sampling:** E17's 135–641 N was every 5th recorded frame; all 110 frames give 101.4–640.7 N (passive 83.5–223.6 N; opencap 70.1–970.4 N). Tendon force is not logged per integrator step.

## E27 — 2026-12-03 · V4: paired anchor, Figure 1/2 and the result-first research page
Slurm 1537599, 1537950, 1538112 (Figure 1), 1538189 (web build + e2e + offline package).
- `scripts/22_paired_anchor.py`: peak rigid-aligned RMS 16.487 mm at frame 42 (t 0.84 s, knee 26.6°, a 0.924); cycle median 8.509 mm.
- `scripts/23_figure1.py`: matched femur-fixed orthographic views (posterolateral 15°, 0.378 mm/px), difference map (viridis 0–50 mm, native median 17.8 mm), mid-belly section (CSA 31.0 vs 27.4 cm², thickness 51.5 vs 45.9 mm), paired video (H.264 + VP9).
- Homepage rewritten (Figure 1 → contributions + Figure 2 → Q1–Q4 → project management); 3D viewer moved to `/demo/`; legacy anchors mapped. Unit 33/33, e2e 10/10 under `/MIM-DT/` and on the offline archive.
- **Deployment (V4):** the first push (`33cdc0b`) failed the `deploy-pages` e2e gate (run 47170188636): at 390 px, one Figure 1 header wrapped to three lines with the runner's fonts, so panels b and c were 6 px apart. The fix in `e7a6ee4` stretches both panels to their shared row; a new e2e step forces a wrapping header (fails without the fix: 22 px, Slurm 1539178; passes with it: 1539182). `tests` 47174987087 and `deploy-pages` 47174987220 then succeeded. build-info reports `e7a6ee4`; key assets return 200 with local byte sizes. The live Playwright suite passed 10/10 (Slurm 1539199). Final Python suite: 49 passed (Slurm 1538929).

## E28 — 2026-12-03 · V4: input-path integrity (TPS single fit, EMG display, trajectory gate)
Slurm 1537625 (TPS), 1537628 (EMG). Test: `tests/test_v4_inputs.py`.
- Stage 05 TPS: legacy re-run reproduces history exactly (0.0 mm); single fit moves path points by median 0.10 mm, p95 0.63, max 0.83 mm (VL ≤ 0.17 mm). Not propagated to FEM (below the 1 mm tolerance).
- Stage 10 EMG display: anti-aliased 250 Hz display series; the 17 solver activation arrays are bit-identical.
- Stage 08f: trajectory validation (shapes, finite, increasing time, a ∈ [0, 1], clock/angle equality).

## E29 — 2026-12-03 · V4: cold-cache performance, V3 (98d5896) vs V4
Slurm 1538273. `results/metrics/web_perf_v4.json` (5 runs per profile, headless Chromium + SwiftShader).
- Phone profile (10 Mbps / 100 ms / 4× CPU), medians: first figure 5455 → 408 ms (V3 = first 3D frame; V4 = Figure 1 image); LCP 1112 → 360 ms; first-view bytes 5.24 → 0.32 MB; GLB/FEM requests on landing 2/1 → 0/0; click to first 3D in V4 2876 ms.
- Desktop: first figure 195 → 12 ms; click to 3D 197 ms; frame p95 33.3 → 16.8 ms.
