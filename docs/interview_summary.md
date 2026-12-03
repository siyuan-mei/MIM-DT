# Interview summary (one page)

**What it is.** A working, training-free digital-twin prototype of one right lower limb: real MRI → pretrained
segmentation with a per-structure benchmark → 3-D anatomy → MRI-personalized OpenSim kinematics → transferred
video motion and measured EMG → two deformation models of the vastus lateralis → public interactive website.

**Key numbers (all measured).** MuscleMap mean Dice 0.838 over 38 structures (VL 0.917); degraded resolution −0.031
with small structures hit hardest (ρ = −0.39). Meshes 0.09 mm from published STL. TPS registration 0.6–1.3 mm surface
error; hip-joint centre 9.7 mm off in the generic model → replaced by an MRI sphere fit. OpenCap IK reproduced ≤ 0.33°.
FEM verified against an analytic beam within 0.4 %; MRI-derived VL FEM converged up to a = 0.75 (435 N, ΔV ≤ 0.44 %).

**What I learned by building it.**
1. A "bad model" was an interface bug (chunking along the stored axis): Dice 0.53 → 0.84 after a lossless reorientation.
2. The reference itself is uncertain (two published versions differ by Dice 0.04; ligaments by 0.3–0.5).
3. Generic joint models, not bone registration, dominate functional error (tibial rotation, foot).
4. Boundary conditions decide deformation: rigid patella attachment produced a 51 % stretch artefact; unloaded
   activation inverts elements; an isolated muscle is under-constrained.
5. Without dynamic ground truth, deformation can only be verified, not validated — the next experiment is
   ultrasound + dynamometry, not a bigger network.

**Honest limits.** Three different people; no tendon segmentation model; FEM a = 1.0 not reached; no
integrated-GPU benchmark; no generalization claim.
