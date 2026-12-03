# 04 · Validation and generalization (RQ4)

## 1. Problem definition
(4.1) How can agreement between predicted and real muscle motion be established? (4.2) Which metrics evaluate
anatomy, motion, deformation and physiology separately? (4.3) How can models generalize across anatomy, body size
and movement? For V1.0 (one anatomical case) generalization is **designed, not demonstrated**.

## 2. State of the art (validation practice)
Segmentation: overlap + boundary metrics in physical units, per structure (MuscleMap; McKay et al., 2024).
Musculoskeletal personalization: joint-centre and moment-arm comparisons against imaging (Stansfield et al., 2026).
Video motion: comparison with marker-based mocap (OpenCap; Uhlrich et al., 2023). Muscle FEM: verification
against analytic cases, and validation of strains/shape with imaging (Blemker et al., 2005).

## 3. Methodology: three evidence categories, attached to every result
| Category | Meaning | Examples in V1.0 |
|---|---|---|
| **A** independent validation | compared with measured data / independent annotation not used to build the result | segmentation vs published labels; landmark (HJC/knee/ankle) errors not used in fitting |
| **B** numerical verification | consistency under the assumed model; reproducibility | FEM beam vs analytic force; volume/det F checks; IK reproduction; TPS hold-out |
| **C** unvalidated / illustrative | no independent reference exists | transferred motion on S01; VL deformation; A–B differences; EMG–demand correlation |

## 4. Metrics per layer (input → metric → output files)
| Layer | Metrics | Files |
|---|---|---|
| Anatomy (segmentation) | Dice, IoU, HD95, ASSD (mm), RVE, FP/FN volume, connected components, laterality audit | `results/metrics/segmentation_benchmark.csv` |
| Anatomy (surfaces) | watertightness, Euler characteristic, components, degenerate faces, triangle quality, mesh-vs-mask volume, distance to published STL, inter-structure penetration | `mesh_qa.csv`, `mesh_penetration.json` |
| Functional anatomy | surface distance after similarity/TPS, TPS hold-out error, joint-centre errors vs image landmarks, MRI-pose residuals, MTU length/moment-arm sensitivity | `results/personalization/registration.json`, `results/motion/opensim_report.json` |
| Motion | joint-angle RMSE vs reference IK (reproduction); ROM; (future: vs mocap of the same subject) | `opensim_report.json` |
| Physiology | spectral checks (mains, band power), activation sensitivity to τ and envelope cut-off, task-demand correlation (descriptive) | `results/motion/emg_report.json` |
| Deformation | volume change, attachment residuals, det F / inversions, penetration, quasi-static speed, force–activation curve, mesh/material sensitivity, runtime; A–B difference | `results/deformation/*.json` |
| Visualization | asset sizes, triangle budget, web-vs-scientific mesh error, browser tests | `results/metrics/web_*.json|txt` |
Rule: correlating an activation with itself, or a deformation driven by a signal with that signal, is **not**
validation (it is excluded).

## 5–7. Implemented system
Automated scripts `03` (benchmark), `05` (landmark checks), `07` (IK reproduction, residuals), `08a` (FEM
verification), `10` (EMG checks), `11–12` (summaries), unit tests (`tests/`, `web/tests/unit`), browser e2e test
(`web/tests/e2e`), CI workflows.

## 8–9. Actual results (summary; details in docs 01–03 and the website section F)
- A: mean Dice 0.838 (38 structures); HJC 9.7 mm, knee 5.4 mm, ankle 4.2 mm.
- B: TPS hold-out 0.2–1.4 mm; IK reproduction ≤ 0.33°; FEM beam ≤ 0.4 %; VL FEM |ΔV/V| ≤ 0.44 %, quasi-static.
- C: VL deformation under transferred motion; A–B passive RMS 2.8–12.3 mm; EMG–demand r = 0.73.
- How to establish agreement with *real* muscle motion (4.1) — not possible with the present data: no subject-
  specific dynamic imaging, ultrasound or mocap exists for S01.

## 10–11. Observed problems and solutions
Evaluation pitfalls found and handled: label semantics differing from documentation (grouped evaluation), partial
labels (ilium-only pelvis → excluded), reference disagreement (reported as uncertainty floor), interface bugs
masquerading as model failure (v0 run kept as evidence), and "plausible-looking" deformation that was a boundary
artefact (line-of-action fix). Failed runs are listed, never replaced.

## 12. Limitations
Single subject, single scanner, single site; no same-session multimodal data; no in-vivo deformation reference.

## 13. Generalization design (future)
1. **Data:** cohort spanning sex, BMI, age and anatomy (≥30 subjects to start), each with static MRI, same-session
   calibrated video + mocap, sEMG (+MVC), dynamometry and ultrasound at fixed angles, optionally 2–3 MRI poses.
2. **Splits:** strictly subject-level (leave-subject-out / grouped k-fold); report per subgroup (body size, sex) and
   per task (squat, sit-to-stand, gait) — task-level hold-out for movement generalization.
3. **Anatomy generalization:** shape-conditioned models (statistical shape model coefficients or a learned shape
   code from the MRI meshes) as surrogate inputs; registration-based correspondence for vertex-level targets.
4. **Metrics:** as in §4 per layer; deformation validated locally (ultrasound thickness/pennation error, force
   error at the dynamometer) and globally where multi-pose MRI exists (surface distance).
5. **Acceptance:** pre-registered thresholds (e.g. Dice ≥ 0.85 for large muscles, HJC ≤ 10 mm, ultrasound thickness
   error ≤ inter-session variability).

## 14. References
McKay 2024 doi:10.3390/jimaging10110262 · Stansfield 2026 doi:10.1371/journal.pcbi.1014073 · Uhlrich 2023
doi:10.1371/journal.pcbi.1011462 · Blemker 2005 doi:10.1016/j.jbiomech.2004.04.009
