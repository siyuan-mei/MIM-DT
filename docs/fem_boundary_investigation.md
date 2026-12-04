# E30 — Boundary-model investigation: deformable VI and distributed distal attachment

**Status: pre-registered 2026-12-04, before any E30 run.** The hypotheses, thresholds, run matrix and retry rule below were fixed before
results were seen. Results are appended under "Results" and never edit this section.

## Why
E25 left two modelling assumptions as the main uncertainty of the FEM evidence:
1. **Rigid distal aponeurosis plate:** the 23 distal VL nodes are attached to one rigid body. The lowest element quality (full trace,
   J 0.035, element 8740; h3 element 74000) sits at its edge and does not converge under mesh refinement. A wider rigid patch already
   raised it to 0.558 (E25, `T_full_distwide`).
2. **Rigid vastus intermedius (VI):** passive tendon load is VI contact force (static 25°: 167.9 N with the VI vs 13.6 N without), and the
   OpenCap squat ends wedged against the VI (penetration up to 4.87 mm, 965 N at 0.1°).

## Model changes (one at a time and combined; everything else identical to M3)
Implemented in `src/artisynth/mimdt/VLFemBoundary.java` (subclass of `VLFemTrajectory`; without options it is M3). Inputs come from
`scripts/27_fem_boundary_inputs.py` (rules are in its docstring; report in `results/fem_boundary/inputs.json`).
- **DA, distributed distal attachment:** no plate. Each of the same 23 distal nodes is tied to the kinematic distal target by its own
  zero-length spring, k_i = k_tendon · A_i/ΣA (lumped surface area). Total stiffness equals the plate's (2·10⁵ N/m).
- **DVI, deformable VI:** the rigid obstacle is replaced by a passive FEM muscle with the **same surface** (`vi_ground.obj`), Gmsh tets
  (hmax 6 mm), the same material law and damping as the VL. The origin is fixed in the femur frame: VI surface within 2.5 mm of the femur,
  upper two thirds, plus vertices initially inside the femur. The insertion is the VI surface within 2.5 mm of the quadriceps tendon or
  patella, tied to the same distal target by area-weighted springs (total k_tendon). VL–VI and VI–femur contact are frictionless with
  the M3 compliance (10⁻⁵ m/N, 10 N·s/m). The VI is passive (no VI EMG exists). VI co-activation with the VL a(t) is one sensitivity run.
- **DVIDA:** both changes.

Fixed choices that are themselves assumptions (reported, not tuned): VI material = VL material; VI tendon stiffness = VL tendon stiffness;
attachment patches are image-derived contact proxies, not confirmed insertions.

## Hypotheses and decision thresholds
| ID | Claim tested | Run(s) | Supported if | Otherwise |
|---|---|---|---|---|
| H0 | The refactor and new class reproduce M3 | `C_cycle_active/passive` | frame-42 paired RMS within 0.25 mm of 16.487 mm and each arm's surface RMS vs the deployed run ≤ 0.25 mm at frame 42 (E25 re-run bound 0.21 mm) | E30 variants are compared only against the C pair, and the discrepancy is reported |
| H1a | The full-trace low-J event is caused by the rigid plate | `DA_full` | integrator worst J ≥ 0.15 (M3: 0.035) | plate rigidity is not the cause |
| H1b | Same, localisation | all DA / DVIDA runs | lowest recorded J element is not within 2 node rings of the distal nodes | the distal region remains the weak point |
| H2 | Passive tendon load is a rigid-VI artefact | `DVI_st_k25_a0.0` | final tendon force < 84 N (50 % of 167.9 N) | VI compliance does not explain it |
| H3 | The squat wedge is a rigid-VI artefact | `DVI_opencap_passive` | completes, VL→VI penetration ≤ 2 mm in ≥ 95 % of frames, and terminal VL–VI contact force < 50 % of 965 N | the clip stays labelled as a contact artefact |
| H4 | The headline 16.5 mm paired effect is robust to both boundary assumptions | DA, DVI, DVIDA cycle pairs | frame-42 paired RMS **and** cycle peak within 16.5 ± 3.0 mm for every variant | the headline becomes boundary-dependent and is reported as the range over variants |
| G | Promotion gate under each variant | each cycle pair | E25 rule unchanged (both arms J_min ≥ 0.2, 0 inverted, bad volume 0, penetration ≤ 2 mm, no integrator J < 0.15 within ±1 frame); for DVI, penetration is measured into the **deformed** VI surface | reported per variant |

The 3.0 mm band is about twice the combined numerical sensitivity (dt 0.28 mm + mesh 1.3 mm, E20/E25).

## Run matrix (`configs/fem_runs/boundary_v5.txt`, runner `scripts/29_fem_boundary_runs.sh`, Slurm preempt_cpu)
Control C (2), DA (cycle pair, full trace, static 25°), DVI (cycle pair, static 25°, squat), DVIDA (cycle pair, full trace, static 25°,
squat), DVIDA co-activated VI (active cycle): 16 runs. The squat uses dt 1 ms, like the accepted M3 squat (`M3_opencap_passive_dt1ms`).
**Retry rule:** a FAILED run gets at most one retry, at dt 1 ms if it ran at 2 ms; no other changes. Failures are kept and reported.

### Amendment 1 (2026-12-04, after the smoke runs only; before any main-matrix result was read)
H1b is applied only to runs with a low-J event: lowest recorded or integrator J < 0.5. Reason: in the smoke runs (`boundary_v5_smoke`,
static 25°, not results), the lowest J is 0.87–0.95, and that harmless minimum sits next to the distal nodes. As first written, H1b
would then "fail" with no low-J event at all. Runs without a low-J event count as consistent with H1b. The thresholds are unchanged.
The smoke runs also showed that the co-activated VI inverts a VI element (10551) during the activation ramp, before the first frame.
The main-matrix run is kept, and the retry rule applies unchanged.

### Amendment 2 (2026-12-04, after the main matrix `boundary_v5`, Slurm 1541797; declared before any r1 run): VI revision r1
All 8 dynamic deformable-VI runs failed. Each failure was a sudden VI element inversion during the preroll at knee 46–49°. The 3 static
25° runs and every rigid-VI run completed. Diagnosis (VI geometry; no tuning against results):
- **Where:** every inverted VI element lies distally, at height fraction 0.03–0.12, and is well shaped (quality 0.47–0.86).
- **Why:** the pre-registered insertion strip (tendon contact, height 0.053–0.263) and the fixed origin overlap in height. The origin
  includes 13 "initially inside femur" nodes at about 0.10, so insertion nodes are only 8–23 mm from fixed nodes. Meanwhile the
  patella moves 20.7 / 37.5 / 53.2 mm at 25 / 47.5 / 72.5°.
- **Not the time step:** the opencap run was already at dt 1 ms and failed at the same VI element (8886) as `DVIDA_full` at 2 ms.

**Pre-registered retry:** the 6 failed 2 ms runs are retried once at dt 1 ms (`<tag>_retry_dt1ms`). The opencap runs already used
dt 1 ms and get no retry.

**Revision r1 (one revision only; a model change, reported separately from the pre-registered DVI):** `scripts/27 --rev r1` uses the
identical VI mesh. Only the two node sets change:
- **Origin:** the rule vertices (within 2.5 mm of the femur, height > 1/3), plus inside-femur vertices above 1/3 only. The 13 lower
  inside-femur vertices stay free (≤ 0.69 mm overlap, resolved by the compliant VI–femur contact).
- **Insertion:** only the distal half of the tendon-contact strip (height ≤ strip median 0.167; 44 vertices, 7.3 cm²).

Insertion-to-origin distance is now 56–74 mm. H0–H4 and the gate are evaluated for r1 with the unchanged thresholds. **If r1 also
fails, there is no further revision.** The deformable VI is then reported as needing an explicit aponeurosis/tendon model.

## Results (2026-12-04; `results/fem_boundary/boundary_results.json`, `scripts/28_fem_boundary_analysis.py`)
Slurm jobs: smoke 1541788; main matrix 1541797 (`boundary_v5`); retries and r1 1541839 (`boundary_v5_r1`).

**Accepted runs** (all strict-reader COMPLETED): C pair, DA pair, `DA_full`, and the static 25° runs `DA_st`, `DVI_st` and `DVIDA_st`.
**Failed (kept):**
- all 8 dynamic deformable-VI runs of the pre-registered spec;
- their 6 dt 1 ms retries, which failed at the same knee angles (47–51°);
- all 10 r1 runs. r1 failed earlier, at knee 19–39°, including its static 25° run. Every failure is a sudden VI element inversion in
  the preroll, before the first recorded frame.

| ID | Verdict | Evidence |
|---|---|---|
| H0 | **supported** | C pair frame-42 paired RMS 16.483 mm (deployed 16.487); arm RMS vs deployed at frame 42: 0.088 / 0.001 mm |
| H1a | **supported** | `DA_full` integrator worst J 0.280 (M3 0.035) |
| H1b | **not supported** | the lowest J is still element 8740, at the distal patch (ring 0), but now J 0.34 (`DA_full`) / 0.44 (DA active cycle) instead of 0.035 |
| H2 | **supported (static only)** | VL tendon force at 25°: 26.2 N with the deformable VI (M3 167.9 N). The distributed attachment alone, with the rigid VI, also gives 35.9 N, and both together give 20.8 N. The VI insertion itself then carries 410 N, a consequence of the assumed VI attachment |
| H3 | **not supported** | no dynamic deformable-VI run completed (pre-registered or r1) |
| H4 | **not evaluable** (DVI variants failed) | DA: frame 42 16.633 mm, cycle peak 16.633 mm at frame 42, within 16.5 ± 3 mm |
| G | see below | DA pair: 110/110 frames admissible; frame 42 active J 0.695, penetration 0.33 mm |

**Finding on the M3 gate:** the control re-run with identical settings has VI penetration 2.03 mm at frame 42 in the active arm
(deployed run: 1.90 mm; threshold 2.0 mm). The re-run pair therefore admits 101/110 frames. Frame 42 is not admissible, and the rule
selects frame 43 (16.31 mm). The deployed pair's 105/110 is correct for the deployed runs, but frame 42 sits at the penetration
threshold, within run-to-run variation. With the distributed attachment, frame 42 passes with a wide margin.

**Interpretation:**
1. The rigid aponeurosis plate is the main cause of the extreme element compression (J 0.035 → 0.28) and of most of the passive
   tendon load. The distal region stays the weakest part of the mesh.
2. The 16.5 mm paired effect is insensitive to replacing the plate (16.63 mm). Per-arm shapes move by 2.0 mm (active) and 0.5 mm
   (passive) at frame 42.
3. A deformable VI with fixed femoral origin and a moving tendon insertion is not feasible with image-proxy attachments. The VI
   tissue between the origin and the insertion cannot follow the 21–53 mm patellar excursion. A deformable VI needs an explicit
   aponeurosis/tendon model (sliding deep aponeurosis, compliant tendon), which this project does not have. The pre-registered
   stopping rule applied after r1; no further revision was made.
4. The released homepage pair stays M3, as recorded. The marginal gate at frame 42 and the DA result are reported next to the claim
   (Q4, report R3).
