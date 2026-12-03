# 03 · Realistic muscle deformation modelling (RQ3)

> **Version note (V4, 2026-12-03).** This document describes the **V1** FEM model and grid (E11–E12): VL with femur
> contact only, no vastus intermedius contact; its states penetrate the VI by up to 14.6 mm (E19). The deployed model is
> **M3** (V3, E17–E20): trajectory-driven VL with compliant frictionless contact against femur and VI, used for Figure 1.
> The V4 failure investigation of the V1 cases (a = 1.0, h = 10 mm) is in `docs/fem_failure_investigation.md` / Exp Logs E23+.

Evidence: **B** numerical verification under the assumed model · **C** illustrative / model-to-model.
No in-vivo deformation measurement of the subject exists → no Category A claim is made here.
Scripts `08a–08e`, `09`, `11`; Java models `src/artisynth/mimdt/`; research log E11–E12.

## 1. Problem definition
Deform the MRI-derived vastus lateralis (VL) as a function of skeletal pose and muscle activation, quantify
volume change, bulging, fibre re-orientation and boundary behaviour, and decide which modelling family suits which
purpose. Sub-questions: (3.1) volume/bulging/fibres/sliding, (3.2) skinning vs blend shapes vs neural vs FEM,
(3.3) realism vs efficiency vs real time, (3.4) training/validation without dynamic MRI.

## 2. Relevant state of the art
Image-based 3-D muscle FEM with transversely isotropic hyperelastic active material (Blemker et al., 2005);
anatomically derived fibre fields from Laplacian vector fields (Choi & Blemker, 2013); combined multibody–FEM
toolkits (ArtiSynth; Lloyd et al., 2012); graphics muscle simulation from imaging (Teran et al., 2005; Wang et al.,
2021); data-driven body-shape/soft-tissue models (SMPL — Loper et al., 2015; Dyna — Pons-Moll et al., 2015);
on-body visualization of biomechanical simulations (PerSiVal — Yu et al., 2024); Gmsh meshing (Geuzaine & Remacle, 2009).

## 3. Selected methodology (two models, same surface topology)
| | Model A — geometric | Model B — FEM |
|---|---|---|
| Driver | skeleton only (femur, patella) | skeleton + activation a(t) |
| Method | attachment-aware blend skinning (weight = smoothstep of a Laplace field) + exact global incompressibility constraint on radial offsets | ArtiSynth `FemMuscleModel`: near-incompressible Mooney–Rivlin matrix (c10 = 500 Pa, κ = 10⁷ Pa) + Blemker muscle (σmax = 300 kPa, λofl = 1.4); Laplacian fibre prior; proximal nodes fixed; distal nodes on a rigid aponeurosis plate tied by springs (k = 2·10⁵ N/m) to the OpenSim-driven insertion |
| Output | V(t) | V, tendon force, volume, det F, von Mises |
| Cost | 6 ms/frame (Python) | ~19 s per quasi-static activation state; ~80–110 s per 0–90° knee sweep (8 cores) |
Alternatives: dual-quaternion skinning (another skinning variant, not needed after the volume constraint);
blend shapes from multi-pose MRI (no multi-pose data); neural surrogate (training prohibited in V1.0).

## 4. Input / output definitions
VL simulation surface: 1,502 vertices / 3,000 triangles (0.07 mm mean deviation from the 153k-triangle scientific
surface, volume −0.18 %); Gmsh volume mesh 2,629 nodes / 10,855 tets (surface preserved exactly, 0 inverted, median
radius ratio 0.82, min 0.11). Attachment candidates (contact proxies ≤2.5 mm): proximal 43 surface vertices
(10.0 cm²) on the femur, distal 23 (3.6 cm²) on the quadriceps tendon/patella. All in the OpenSim ground frame (m).

## 5. Formulation
- Model A: v′ = (1−w)v + w A(t)v; then v″ = v′ + α g(u) r⊥(v′), g = 4u(1−u), α by bisection s.t. Vol(v″) = Vol₀.
- Distal boundary A(t): translation with the patella-fixed insertion point + minimal rotation of the line of action
  (`src/mimdt/boundary.py`), shared by A and B.
- Model B: Ψ = Ψ_MR(I₁,I₂) + κ/2 (J−1)² + Ψ_Blemker(λ_f, a); fibre direction f₀ = ∇u/|∇u|; deformed fibre f = F f₀/|F f₀|
  (handled inside the material). Implicit (constrained backward Euler) quasi-static stepping, dt = 2 ms, activation
  ramp 1 s, hold 0.5 s.

## 6. Justification
A is the interpretable kinematic baseline: exact attachments and volume, no physics claims. B adds the
activation–mechanics coupling the geometric model cannot express, at a cost acceptable for offline precomputation.
Sharing one topology allows a vertex-wise A–B comparison and cheap browser playback.

## 7. Implemented system
`08a` beam verification (`MuscleBeamVerification.java`), `08b` VL tet mesh + fibres + attachments, `08c` boundary
trajectory, `08d` experiment matrix (`VLFemModel.java`), `08e` bounded retry, `09` Model A, `11` web export.

## 8. Experimental setup
(i) Beam 0.10×0.02×0.02 m: isometric / free / compliant boundary, a ∈ [0,1], κ ∈ {5·10⁵, 10⁷, 10⁸}, resolution 2–6.
(ii) VL at the MRI pose: a ∈ {0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1.0}; sensitivity at a = 0.2 (c10, κ, k_tendon,
interior mesh size); knee 0→90° passive, a = 0.2, passive with femur contact.

## 9. Actual results
- **Beam (B):** isometric reaction within 0.4 % of σ·a·A for a = 0.1–1.0; reactions balance; refinement converges.
  Volume error ∝ 1/κ (8.6 % at 5·10⁵ Pa → 0.05 % at 10⁸ Pa). Compliant boundary: force = k·Δx; mid-section bulge
  0.07 → 0.67 mm (a = 0.1 → 1.0).
- **VL fixed pose (B):** tendon force 36, 70, 135, 196, 308, 435 N for a = 0.05…0.75; |ΔV/V| ≤ 0.44 %;
  min det F 0.83 → 0.41; quasi-static (node speed ≤ 6·10⁻¹⁰ m/s); max displacement 23–51 mm.
- **Sensitivity (a = 0.2):** c10 500/5000/20000 Pa → 135/126/109 N; κ = 10⁸ → ΔV 0.013 %; k_tendon 5·10⁴…10⁶ N/m →
  133–135 N; interior mesh 4 mm converged, 10 mm diverged.
- **Pose (B/C):** passive tendon force 13 → 44 N (30→90°); with a = 0.2: 155 → 177 N; femur contact active only ≥ 80°.
- **Model A (B):** exact volume (skinning alone +14 % at 90°); attachment residual 0; ≤0.7 % vertices inside the femur.
- **A vs B (C):** passive surface difference RMS 2.8 mm (10°) → 12.3 mm (90°).
Figures: `results/figures/render_deformation.png`, `fem_and_geometric_metrics.png`.

## 10. Observed problems and root causes
Unloaded activation → element inversion (physically: no load path); per-node tendon springs unstable → rigid
aponeurosis plate; rigid patella attachment over-rotates the distal muscle → line-of-action boundary; c10 = 500 Pa
needs dt ≤ 2 ms; a = 1.0 diverges at one element in a region with very low |∇u| (2nd percentile) — fibre direction
verified tangential and coherent, so the cause is under-constraint of an isolated muscle, not fibre noise (E12).

## 11. Implemented solutions
Compliant aponeurosis/tendon boundary, shared line-of-action boundary, step-size study, explicit failure logging
(no failed state is replaced by another result).

## 12. Remaining limitations
No fascia lata/ITB, no neighbour contact or muscle–muscle sliding (tissue sliding is **not** claimed); contact with
the femur only; fibre field and material parameters are priors; a = 1.0 not reached; knee sweep at 15°/s is
slowly varying, not strictly static; no dynamic ground truth.

## 13. Future directions — and answers to 3.2–3.4
- **Which method for what (3.2):** skeletal animation for bones; geometric skinning + volume constraint for real-time
  display and data augmentation; blend shapes when multi-pose imaging exists; FEM for activation-dependent mechanics,
  stresses and contact; neural surrogates to make FEM-quality deformation real-time.
- **Balance (3.3):** offline FEM on HPC → precomputed states → browser playback (what V1.0 does); next: a surrogate
  f(pose, activation, shape code) → vertex offsets trained on FEM states, evaluated on held-out poses/activations.
- **Without dynamic MRI (3.4):** train surrogates on simulated FEM data (multi-muscle, varied material/fibre priors),
  validate on sparse but real measurements — ultrasound thickness/pennation/fascicle length at fixed angles and
  several contraction levels with dynamometer force, plus 2–3 static MRI poses. This validates *local* deformation,
  not the full 3-D field.

## 14. References
Blemker 2005 doi:10.1016/j.jbiomech.2004.04.009 · Choi & Blemker 2013 doi:10.1371/journal.pone.0077576 · Lloyd 2012
doi:10.1007/8415_2012_126 · Geuzaine & Remacle 2009 doi:10.1002/nme.2579 · Teran 2005 doi:10.1109/TVCG.2005.42 ·
Wang 2021 doi:10.1145/3443703 · Loper 2015 doi:10.1145/2816795.2818013 · Pons-Moll 2015 doi:10.1145/2766993 ·
Yu 2024 doi:10.1109/MCG.2024.3494598
