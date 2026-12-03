# FEM failure investigation (E23–E26, V4)

Status: completed 2026-12-03 (all matrices finished). Gates and tolerances were recorded BEFORE the comparisons; results follow below.

## Acceptance gates and tolerances (declared 2026-12-03, before the convergence matrices diag_v1_conv / diag_m3 were evaluated)

Gates for every run (a run that misses one is reported, never replaced):
- `COMPLETED` line in the solver log, all recorded outputs finite, and the number of recorded frames/states as expected (no interrupted or
  stale outputs: the runner writes a fresh isolated directory per matrix and records the git commit).
- Minimum element det F (J, integration point) > 0 at **every integrator step** (per-step monitor, not only recorded frames).
  J < 0.1 at any step is flagged for review even if the run completed.
- Bad-element measure: rest-volume-weighted fraction of elements with J < 0.2 ("bad volume fraction"), reported per step/frame.
- Global volume change |V/V0 − 1| reported (soft incompressibility, κ = 1e7 Pa): a globally small value does not clear local distortion.
- Contact runs: maximum signed penetration of the VL surface into femur/VI; compliant contact must stay ≤ 2 mm (order of the MRI voxel
  size and the segmentation surface error) to be called "contact-consistent".

Comparison tolerances (rationale: well below the imaging/segmentation scale of ~1 mm and the 10 mm mean element edge, so that a change
that passes is not detectable in the data the model is built from):
- Time step (dt vs dt/2, same mesh): surface RMS ≤ 0.5 mm, tendon force relative difference ≤ 2 %.
- Mesh (h vs finer h, identical surface vertices, so the comparison is on the common mapped surface): surface RMS ≤ 1.0 mm, tendon
  force and proximal reaction relative difference ≤ 5 %.
- A numerical change (dt, formulation, mesh) that makes a failing run pass is accepted only if the passing run agrees with its finer
  reference within these tolerances; otherwise it is reported as "passes but unconverged".
- A model change (attachment/load transfer, material, contact) is never a "fix" of a numerical failure; it is reported as a
  sensitivity with its physical rationale.

## Pre-registered variant definitions

Recording note: the V1 matrices `diag_v1_repro`, `diag_v1_variants` and `diag_v1_conv` and the M3 matrix `diag_m3` were launched before
this section was written. Their tolerances (above) were fixed before any comparison was evaluated. The hypotheses below were written
before the `diag_m3` outputs were read. Variants launched after this point are defined here before launch.
Common invariants unless stated otherwise: the same surface vertices (1502, identical across meshes), proximal fixed nodes, distal plate
with 4 springs (k = 2e5 N/m total), Laplace fibre prior, BlemkerMuscle (σmax 300 kPa), κ = 1e7 Pa, gravity off, the same trajectory file
and protocol (preroll/settle), ConstrainedBackwardEuler. **Numerical** = dt, mesh, formulation, solver threads. **Model** = attachment,
material, contact law, rigid-neighbour assumption, prestress.

### V1 historical cases (bounded)
| ID | kind | hypothesis | single change | comparator / window | pass / reject |
|---|---|---|---|---|---|
| R_* | reproduction | the logged failures are reproducible with the current toolchain | none (+ read-only per-step monitor) | original run log (element, min detJ) | same element and min detJ → reproduced |
| R16_* | numerical | failure counts depend on the Pardiso thread count | 16 solver threads | R_* | same element/time → thread-independent |
| V_a1.0_dt0.5ms | numerical | the a = 1.0 inversion is a time-integration overshoot of a local snap | dt 2 → 0.5 ms | R_act_a1.0, full 1.5 s | passes gates and agrees with dt 0.25 ms within tolerance → accepted |
| V_a1.0_incompNODAL | numerical | element-constant pressure stiffens/locks the cap element | soft incompressibility ELEMENT → NODAL | R_act_a1.0 | passes → formulation-sensitive |
| V_a1.0_mesh_s2539 | numerical | the cap element 3447 / its interior node is the defect | local interior-node optimisation (5 nodes, ≤ 1.3 mm) | R_act_a1.0 | passes → local mesh defect; fails elsewhere → not element-specific |
| V_a1.0_distwide | model | the load path through a small distal patch concentrates strain | distal patch 23 → 51 nodes (≤ 10 mm growth) | R_act_a1.0 | sensitivity only |
| V_a1.0_c5k | model (sensitivity) | the 1 kPa matrix shear modulus is too soft against active fibre stress | c10 500 → 5000 Pa (M3 value) | R_act_a1.0 | sensitivity only, never a fix |
| R/V/C_h10_* | numerical | the h10 inversion is a rest-mesh defect, a mapping error, or deformation-induced collapse | local node optimisation / dt 0.5 ms / NODAL / c10 | h6, h4 (and h3) at the same load | supported discretization = finest pair within the mesh tolerance |

### Deployed M3 trajectories (priority)
| ID | kind | hypothesis | single change | comparator / window | pass / reject |
|---|---|---|---|---|---|
| T_full_ref | reproduction | uci_full worst J 0.0334 @ elem 8740 (t_sim 10.344 s) is reproducible | none (VLFemTrajDiag) | traj_m3/M3_uci_full, all 765 frames | identical worst J/element → reproduced |
| T_full_dt1ms | numerical | the low-J window is a time-step artefact | dt 2 → 1 ms | parent, all frames | worst J rises above 0.2 and surface RMS ≤ 0.5 mm → time-step-limited |
| T_full_h4 | numerical | element 8740 is a resolution artefact at the plate edge | h6 → h4 mesh | parent, all frames, common surface | worst J > 0.2 and surface RMS ≤ 1 mm → mesh-limited; RMS > 1 mm → unconverged |
| T_full_mesh8740 | numerical | local element shape at the plate edge controls the minimum | local interior-node optimisation around 8740 | parent | worst J > 0.2 with RMS ≤ 1 mm |
| T_full_incompNODAL | numerical | the pressure formulation controls the local minimum | ELEMENT → NODAL | parent | as above; formulation sensitivity |
| T_full_distwide | model | the minimum is the rigid-plate attachment edge (load transfer) | distal patch 23 → 51 nodes | parent | sensitivity: location/size of the low-J region |
| T_full_comp2.5e-6 | model (contact parameter) | VI/femur contact compliance drives the distortion | compliance 1e-5 → 2.5e-6 m/N | parent | sensitivity |
| O_comp2.5e-6 | model (contact parameter) | opencap penetration (≈4.5 mm) is the compliant layer depth | compliance 1e-5 → 2.5e-6 m/N | M3_opencap_passive_dt1ms | penetration ≤ 2 mm with completion → contact-consistent variant |
| O_noVI / O_nocontact | control | passive tendon load in the squat is caused by VI contact | VI obstacle removed / all contact removed | M3_opencap_passive_dt1ms | tendon force ratio vs parent |
| P_rest_k0(_nocontact) | control (unloaded) | at knee 0°, a = 0 the model is unloaded (no prestress from initial overlap) | trajectory = rest | — | tendon force ≈ 0 N (≤ 5 N) |
| P_k25_noVI / _nocontact | control | 168 N passive tendon force at 25° is caused by contact | VI / all contact removed | M3_st_k25_a0.0 | tendon force ratio |

### Homepage pair (uci_cycle active / passive) — promotion-gate references (defined before launch of `diag_cycle_pair`)
| ID | kind | hypothesis | single change | comparator / window | pass / reject |
|---|---|---|---|---|---|
| G_cycle_passive_dt1ms | numerical | the passive arm is time-step converged | dt 2 → 1 ms | traj_m3/M3_uci_cycle_passive, all 110 frames | surface RMS ≤ 0.5 mm every frame |
| (existing) conv_m3/M3_uci_cycle_dt1ms | numerical | the active arm is time-step converged | dt 2 → 1 ms | traj_m3/M3_uci_cycle | surface RMS ≤ 0.5 mm every frame |
| G_cycle_active_h4 / G_cycle_passive_h4 | numerical | the paired active-vs-passive shape difference is mesh-converged | h6 → h4 (both arms, identical BCs) | the h6 pair, all frames | per-frame paired Kabsch RMS changes ≤ 1 mm; frame-42 value reported |

Frame-quality rule (declared before evaluating any frame): a recorded frame of a pair is **admissible** for a static figure only if, in
BOTH arms: frame element min J ≥ 0.2, zero inverted elements, rest-volume fraction with J < 0.2 equal to 0, maximum VI/femur
penetration ≤ 2 mm, and no integrator step with min J < 0.15 within ±1 frame interval (log lowJ lines). The default representative
frame is the frame with the largest paired RMS among admissible frames; if frame 42 (the current peak) is admissible it stays.

## Results — V1 historical cases (E23, E24)

Run outputs: `$MIMDT_WORK/fem/diag_v4/<matrix>/`; specs `configs/fem_runs/diag_*.txt`; summary `results/fem_diag/diag_summary.json`;
mesh diagnostics `results/fem_diag/mesh_quality.json`, `variant_inputs.json`. Runner `scripts/19_fem_diag_runs.sh`, model wrapper
`src/artisynth/mimdt/VLFemDiag.java` (inherits VLFemModel unchanged + read-only per-step monitor). Integrator: ConstrainedBackwardEuler;
soft incompressibility as actually used by the V1/M3 models: **ELEMENT** (logged by `getSoftIncompMethod()`; the earlier statement that
AUTO resolves to nodal for linear tets is not what this ArtiSynth build does).

### act_a1.0 / act_a1.0_retry (element 3447)
- **Reproduced exactly** (R_act_a1.0, 4 and 16 solver threads): element 3447, min detJ −2.747e−7, first inverted step t = 0.042 s at
  excitation **0.042** (not near a = 1). The retry (dt 1 ms, 2 s ramp) inverts the same element at t = 0.052 s, excitation 0.026.
- Element 3447: surface element (3 surface nodes + interior node 2539), rest volume 5.4 mm³, radius ratio 0.39 (7th percentile), min
  dihedral 25°, cap height 3.6 mm, 44.5 mm from the distal patch, 239 mm from the proximal patch, fibre coherent with its neighbours
  (mean |f·f| 0.98). Not a degenerate or attachment element.
- Time history: J(3447) rises smoothly to 1.0049 and then jumps to −8.50 **in a single 2 ms step** (neighbour 8029 to +9.78). The a = 0.75
  run shows the same event at t ≈ 0.046 s (J 1.0051 → 0.9955) and survives. With aborts disabled the next step reports "num perturbed
  pivots = 10" and an unstable velocity: the tangent loses positive definiteness locally (a snap), and the single-iteration implicit step
  overshoots through inversion.
- One change at a time (parent R_act_a1.0): local mesh improvement around node 2539 → fails earlier at element 8779 (35 mm away);
  wider distal patch → fails at 8148; NODAL incompressibility → fails at t = 0.014 s at 8682. **dt 0.5 ms → COMPLETED** (worst J 0.360,
  element 10486, 0 inverted, bad-volume fraction 0, |ΔV/V0| ≤ 0.5 %); dt 0.25 ms reaches the identical hold state (surface RMS 0.00 mm,
  tendon 553.7 N both: the hold is a static equilibrium, node speeds ~1e−13 m/s). Sensitivity c10 500 → 5000 Pa also completes
  (6.2 mm RMS different shape; not a fix).
- **Disposition: explained and recovered (numerical).** The failure is a time-step-limited overshoot of a local snap at low excitation,
  not an element-3447 defect and not a load-transfer problem. Accepted recovery run: `diag_v1_variants/V_a1.0_dt0.5ms`.
  Mechanism hypothesis (not proven): negative active-fibre tangent (BlemkerMuscle with optimal stretch 1.0) against a very soft matrix
  (2·c10 = 1 kPa); supported indirectly by the c10 = 5 kPa sensitivity completing at dt 2 ms.

### mesh_h10_a0.2 (149 inverted elements)
- No invalid rest elements (restInverted 0, all volumes > 0), **no mapping errors** (surface vertices identical to h6/h4 to 0.0 mm;
  proximal/distal node sets identical point sets; unit fibres).
- Reproduction at 4 and 16 threads: first inversion t = 0.770–0.774 s (excitation 0.154) with **1–6** inverted elements, all sharing
  interior node 1697 (rest radius ratio 0.42–0.70). The originally logged count 149 is not reproduced; the count at abort depends on how far
  the failing step overshoots and is not a stable diagnostic.
- dt 0.5 ms still fails (t 0.84 s, same node-1697 cluster) → not a time-step artefact. Local improvement around nodes 1697/1779 moves the
  failure to element 5605 (interior node 1690, 250 mm away, t 0.93 s) → multiple weak interior nodes. NODAL and c10 = 5 kPa complete
  (formulation / material sensitivities).
- **Disposition: explained — deformation-induced local collapse of the coarse mesh** (single interior nodes snapping through under
  activation); h10 is not a supported discretization at c10 = 500 Pa.
- Matched mesh comparison on the common surface (V1 load a = 0.2, equilibrium hold): h6 vs h3 3.35 mm RMS (max 11.6 mm), h4 vs h3 1.49 mm
  (max 3.0 mm), tendon force 136.0 / 135.4 / 134.9 N; at a = 1.0 (dt 0.5 ms): h6 vs h3 3.29 mm, h4 vs h3 1.60 mm, tendon 553.7 / 550.4 /
  545.2 N. Global forces are mesh-converged (≤ 1.6 %); the soft V1 surface shape is **not** converged to the 1 mm tolerance at h6 or h4.

### h3 references for the deployed trajectories (defined before launch of `diag_h3_traj`)
| ID | kind | hypothesis | single change | comparator / window | pass / reject |
|---|---|---|---|---|---|
| G_cycle_active_h3 / G_cycle_passive_h3 | numerical | the h4 pair is mesh-converged (h4 vs h3 ≤ 1 mm per arm; paired RMS change ≤ 1 mm) | h6 → h3 (both arms, identical BCs) | h4 and h6 pairs, all 110 frames | per-arm surface RMS h4–h3 ≤ 1 mm and paired-RMS change ≤ 1 mm → h4 pair supported |
| T_full_h3 | numerical | the full-trace worst-J window is resolved at h4 (worst J h3 ≈ h4, both > 0.2) | h6 → h3 | T_full_h4, all 765 frames | worst J > 0.2 and h4–h3 surface RMS ≤ 1 mm |

## Results — deployed M3 trajectories (E25)

### uci_full: det F ≈ 0.035 at element 8740
- Element 8740: surface element with **2 of its 4 nodes tied to the rigid distal aponeurosis plate** (centroid 2.7 mm from the patch),
  rest radius ratio 0.69 — a good element at the plate edge.
- Reproduction T_full_ref: worst per-step J 0.0325 at element 8740 (t_sim 6.904 s) vs the original 0.0334 at 8740 (10.344 s); both runs
  pass through both low-J windows (t_sim ≈ 6.9 s and ≈ 10.34 s, knee ≈ 46°, a ≈ 0.44–0.51) — reproduced in location and magnitude,
  not bitwise (160 vs 236 integrator steps with J < 0.15).
- One change each (all full 765-frame replays from the original initial conditions):
  dt 1 ms → 0.0337 at 8740 (not time-step limited); local interior-node optimisation around 8740 → 0.068 at 8740; NODAL incompressibility →
  FAILED (inversion at t_sim 3.68 s); contact compliance 2.5e-6 m/N → FAILED (t_sim 4.154 s); **h4 mesh → COMPLETED, worst J 0.329
  (element 24945), no step with J < 0.15**; wider distal patch (model) → worst J 0.558 (element 2820).
- **Disposition: explained — strain concentration at the edge of the rigid distal plate (a boundary-condition singularity), not a
  time-step effect.** h4 removes the J < 0.15 window on this trajectory, but refinement does not converge locally: on h3 the active cycle
  arm has its worst J (0.309) at element 74000 next to the plate (2 plate nodes, rest radius ratio 0.10), and the passive cycle arm FAILS
  at element 18429 (6.8 mm from the patch, good rest quality, single-step inversion at τ 0.758 s, knee 29.3°), also with dt 1 ms (retry
  1 of 1, τ 0.97 s). The wider distal patch (model change) removes the concentration at h6 (worst J 0.558). A physically distributed
  distal attachment (aponeurosis/tendon compliance) is required; refinement alone is not the fix.
- Surface agreement with the parent over all 765 frames (common surface, femur-fixed solver frame): T_full_ref median 0.02 mm but
  **max 4.72 mm RMS in τ ≈ 11.6–13.7 s (frames 582–685), tendon force up to 62 % different**; the re-run and the dt 1 ms run agree with
  each other to ≤ 1.09 mm (4 frames > 0.5 mm). The deployed `M3_uci_full` therefore contains a window whose state is not reproducible
  (path-dependent contact configuration) — this concerns the full-trace clips, not the homepage cycle pair. h4 vs parent: median 1.54 mm,
  max 5.51 mm; local improvement 8740: median 0.67 mm; wider distal patch: median 4.32 mm (model change).

### Passive tendon force against the rigid VI and opencap penetration
- Unloaded control (knee 0°, a = 0): 2.6 N with contact (residual de-overlap contact 2.6 N), 0.0 N without contact → no meaningful
  prestress from the initial geometry.
- Static knee 25°, a = 0: **167.9 N with the rigid VI, 13.6 N without VI (and without any contact)**; the VI contact force (170.7 N)
  balances it. The deployed passive forces are therefore VI-contact forces transmitted through the tendon spring, not passive fibre/
  matrix tension.
- Opencap passive squat (dt 1 ms): with VI up to 970 N and **964.7 N at the end of the recording with the knee back at 0.1°**; without VI
  ≤ 76 N (end 0.1 N); without any contact ≤ 52 N. With VI the VL does not return: it remains wedged against the rigid VI. Stiffer contact
  (2.5e-6 m/N) fails at t_sim 4.075 s (inversion at element 10295, knee 36.8°) → the deeper penetration cannot be removed by stiffening
  the compliant layer within this model.
- Penetration of the VL surface into the VI (signed distance, every frame): with VI max **4.87 mm** (τ 2.15 s, knee 21°), **4.28 mm in the
  last frame**, 82/197 frames > 2 mm (femur ≤ 1.04 mm); without the VI obstacle the VL surface would occupy up to 12.6 mm of the VI
  volume at deep flexion (knee 74°), i.e. the conflict is geometric and real in this model, and the compliant layer absorbs ~5 mm.
- **Disposition: explained — rigid-VI contact artefact** (model limitation). The deployed opencap clip violates the frame rule in
  82/197 frames and ends in a wedged state (965 N at knee 0.1°); it should not be presented as a passive-mechanics result. A coupled deformable VL–VI pair (VI as an FEM body with its own
  attachments, two-sided contact) was **not run**; it needs a VI volume mesh, VI attachment/boundary conditions and VI material
  parameters, none of which exist in the current inputs.

### Force sign of the contact sum (diagnostic)
In the three static contact runs the logged quantities close equilibrium as R + T − C (residual ≤ 0.3 N for |C| up to 538 N); R + T + C
never does. Both fixed-sign candidates are kept in the analysis output; no one-contact fixture was run.

### Homepage pair — promotion gate (`results/fem_diag/promotion_gate.json`)
- Frame 42 (t 0.84 s, knee 26.6°, a 0.9237), h6 pair: active J_min 0.230 (element 5920), 0 inverted, bad-volume fraction 0, |ΔV/V0| 0.70 %,
  VI penetration 1.90 mm, femur 0.35 mm, VI contact 482 N (119 contacts), tendon 602 N; passive J_min 0.868, 0 inverted, VI penetration
  1.36 mm, VI contact 186 N, tendon 172 N; no integrator step with J < 0.15 within one frame. **Admissible.**
- Over the full matched trajectories: active J_min 0.176 (frame 20, element 8740), bad-volume ≤ 2.9e−5, VI penetration ≤ 2.20 mm (frame 104);
  passive J_min 0.512, penetration ≤ 1.92 mm. Inadmissible frames (rule): 20–22 (J < 0.2 at element 8740) and 103–104 (penetration
  2.10–2.20 mm). Frame 42 lies outside these windows; it is the paired-RMS peak among admissible frames, so the rule keeps frame 42.
- Paired RMS (Kabsch, proper rotation, 1502 vertices): **16.487 mm** at frame 42 (from solver nodes; equals the decoded-clip anchor).
  dt 1 ms references: per-arm surface RMS at frame 42 0.059 mm (active) / 0.002 mm (passive), max over frames 0.28 / 0.15 mm.
  h4 pair (both arms rerun, identical BCs): paired RMS 16.618 mm at frame 42 (peak at frame 42), max change over all frames 0.95 mm;
  109/110 frames admissible (frame 21: penetration 2.13 mm); worst J 0.340 / 0.708. Per-arm absolute surfaces differ more (active up to
  4.6 mm RMS, 1.88 mm at frame 42; passive up to 2.7 mm, 0.89 mm at frame 42), and the active tendon force differs by up to 80 % during the
  activation rise (frame 22: 266 vs 479 N) while agreeing at frame 42 (602 vs 601 N).

## Integrity fixes (E26)
- `src/mimdt/fem_runs.py`: strict reader `read_completed_run` (terminal COMPLETED marker as the last log line — legacy repeated identical
  markers accepted only as the terminal block and flagged; CSV rows == marker frames; frame index 0..K−1; all finite; strictly increasing
  t_sim and t_traj; n_inverted == 0 and min det F > 0 in every row; payload size == frames × nNodes × 12 B; little-endian float32 with a
  magnitude / rest-mesh plausibility check; node and element counts against the mesh; optional requested end time; solver exceptions in the
  launcher output are fatal) and the forensic `read_partial_run` (longest complete prefix, labelled partial). Applied to every existing
  index: all runs marked COMPLETED are accepted, all FAILED runs rejected.
- `scripts/18_fem_trajectory_analysis.py`: uses the strict reader (no trimming to a common length; failed runs only through the labelled
  forensic prefix); cheap scalar extrema over every recorded row, geometry at the declared stride (`sampling` block); cache keyed by
  (matrix, tag) with the full identity (matrix, tag, attempt, mesh id) stored per run; sliding over consecutive frames split into
  "near-surface tangential path" and "force-bearing slip" (inside the compliant layer); CSA only for simple sections (all loops closed,
  none nested; otherwise `None` plus flags); force residual reported for both fixed contact-sign candidates over the run; pose/time-matched
  comparisons rejected unless frames, time and knee angle match; `--out-dir` so re-analysis does not overwrite published files.
- `scripts/18b_fem_convergence.py`: strict reader; comparisons rejected unless the rest-surface correspondence, frame count, time, knee angle
  and activation match (E20 numbers reproduced unchanged: 0.278 mm dt, 1.303 mm mesh).
- `scripts/08g_fem_trajectory_runs.sh`: fresh attempt directory per launch (never an existing directory), per-attempt class directory,
  launcher exit code checked, strict reader incl. requested end time (log tEnd) decides COMPLETED, mesh id (sha1 of nodes + elements of the
  -dir actually used) recorded per run. `scripts/19_fem_diag_runs.sh` follows the same rules.
- `VLFemTrajectory.java` (additive, numerics unchanged): `while (bb.hasRemaining()) nodesOut.write(bb)`; CSV write errors propagate; node
  channel forced/closed and CSV closed before the single COMPLETED marker; no frame written after the marker.
- Tests: `tests/test_fem_runs.py` (good fixture + deliberately bad fixtures: missing/non-terminal/disagreeing markers, row-count mismatch,
  non-contiguous index, NaN, non-monotone time, inversion, det F ≤ 0, short payload, big-endian payload, wrong mesh, wrong end time, partial
  prefix; 18b incompatibility; CSA nesting detector) and `tests/test_fem_diag.py` (pins the documented conclusions).

### Bounded retry of the failed h3 passive reference (defined before launch of `diag_h3_retry`)
`G_cycle_passive_h3` FAILED: a single-step inversion (J from ≥ 0.15 to −1.02) at element 18429, t_sim 2.758 s (τ 0.758 s, knee 29.3°, a = 0).
| ID | kind | hypothesis | single change | comparator | pass / reject |
|---|---|---|---|---|---|
| G_cycle_passive_h3_dt1ms | numerical (retry 1 of 1) | the h3 failure is a time-step overshoot like E23 | dt 2 → 1 ms | G_cycle_passive_h4 / h6 passive, all frames | completes and passes gates → used as the passive h3 reference; fails → reported, no further retry |

### Matched passive arm for the h4 full trace (defined before launch of `diag_full_pair_h4`)
| ID | kind | hypothesis | single change | comparator | pass / reject |
|---|---|---|---|---|---|
| T_full_passive_h4 | numerical | an h4 full-trace pair (with T_full_h4) is admissible over all frames | h6 → h4 (passive arm, identical BCs to T_full_h4) | traj_m3/M3_uci_full_passive | completes, J ≥ 0.2, penetration ≤ 2 mm → the full-trace pair can be promoted only as an h4 pair (never mixed with h6) |

### Reproduction of the homepage pair (defined before launch of `diag_cycle_ref`)
| ID | kind | hypothesis | single change | comparator | pass / reject |
|---|---|---|---|---|---|
| G_cycle_active_ref / G_cycle_passive_ref | reproduction | the deployed homepage arms are reproducible (unlike the full-trace window τ 11.6–13.7 s) | none (VLFemTrajDiag, current toolchain) | traj_m3/M3_uci_cycle(_passive), all 110 frames | surface RMS ≤ 0.5 mm every frame and paired RMS at frame 42 within 0.1 mm |
- Reproduction (`diag_cycle_ref`, identical arguments): active arm max surface RMS 0.21 mm over 110 frames (0.07 mm at frame 42), passive
  0.05 mm (0.0005 mm at frame 42); worst per-step J 0.1756 at element 8740 (original 0.1752) and 0.5034 at 9808 (original 0.5034).
  The homepage pair is reproducible within the 0.5 mm tolerance; the tendon force differs by up to 36 N during the activation transient.

### Corrected re-analysis of the deployed matrices (`results/fem_diag/reanalysis/`, Slurm 1538087)
- Sliding against the VI, all consecutive recorded frames: uci_cycle (active) near-surface tangential path median **20.8 mm** (400
  vertices, p95 72 mm) vs **force-bearing slip** (inside the compliant layer in both frames) median **10.5 mm** (219 vertices, p95 46 mm);
  uci_full 90.1 mm path vs 46.9 mm force-bearing (230 vertices); opencap 11.8 vs 12.1 mm (105 vertices). The earlier "slip median 17 mm"
  (E19) was a near-surface path on sampled frames and must be relabelled; only the force-bearing value is contact slip.
- Force residual, both fixed-sign candidates, max over frames relative to the tendon force: uci_cycle R+T+C 3.90 vs **R+T−C 0.15**;
  uci_full 4.09 vs 0.10; st_k25_a0.9 1.79 vs 0.005 → the minus-sign convention is the consistent one (dynamic frames keep inertial/damping
  residuals of ≤ 15 %).
- CSA: every section at the 30/50/70 % heights of the reported runs is a single closed, non-nested loop, so the published CSA values are
  unaffected by the nesting check (st_k25_a0.9 mid-belly 31.0 cm², thickness 51.8 mm, unchanged).
- Tendon force ranges over all recorded rows: uci_cycle 101.4–640.7 N (sampled 135.3–640.7), uci_full 85.8–650.3 N (88.9–649.9).

## Dispositions and clip recommendations
| case | disposition | deployed clip change |
|---|---|---|
| act_a1.0 / retry (V1) | explained, recovered numerically (dt 0.5 ms; equilibrium identical at 0.25 ms) | none (V1 grid is not on the homepage); `V_a1.0_dt0.5ms` can fill the missing a = 1.0 V1 state |
| mesh_h10_a0.2 (V1) | explained: deformation-induced collapse around single interior nodes; h10 unsupported | none |
| uci_full det F 0.035 @ 8740 | explained: rigid distal-plate edge singularity; not time step; not convergent under refinement | full-trace clips: label the window; the deployed run also has a non-reproducible window τ 11.6–13.7 s (≤ 4.7 mm) |
| opencap penetration / 955–970 N | explained: rigid-VI contact artefact, wedged end state, 82/197 frames > 2 mm | withdraw from the homepage or label as contact-artefact-affected; no admissible variant exists (stiffer contact fails, no VI removes the contact) |
| passive tendon load vs rigid VI | explained: VI contact force (167.9 vs 13.6 N without VI at 25°) | relabel passive force traces as "includes rigid-VI contact"; do not quote as passive muscle force |
| E17 force range 135–641 vs 101–641 N | sampling difference (every 5th frame vs all frames), same run | use 101.4–640.7 N (all recorded frames) |
| homepage pair, frame 42 | admissible, reproducible, paired metric mesh-insensitive | **keep** the deployed h6 pair; optional h4 pair (`diag_cycle_pair/G_cycle_*_h4`, both arms identical) needs a mesh-aware clip exporter (script 18 `export_clip` uses the h6 node/surface map) |

### Full-trace mesh references (h4 pair and h3)
- `T_full_passive_h4` (matching `T_full_h4`): COMPLETED, frame J_min 0.672, bad volume 0, VI penetration ≤ 1.96 mm, tendon 79.0–236.7 N;
  vs the deployed h6 passive arm median 1.04 mm, max 1.82 mm RMS. The active h4 arm: J_min 0.331, VI penetration ≤ 2.17 mm.
- `T_full_h3`: COMPLETED, worst per-step J 0.3045 at element 74000 (plate edge, t_sim 6.964 s). Against h3: h4 median 1.14 mm / max 4.84 mm
  RMS, h6 median 1.80 / max 5.51 mm; tendon force median 7.1 % (h4) and 5.3 % (h6), transient maxima ~70 %.
- Conclusion: global shape on the full trace converges slowly (h4 still ~1.1 mm median from h3), the transient tendon-force time course is
  mesh-sensitive, and the plate-edge minimum J stays ≈ 0.30–0.33 at h4/h3 on this trajectory (while the h3 passive cycle arm fails).
