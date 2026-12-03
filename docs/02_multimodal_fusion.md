# 02 · Multimodal data fusion and motion driving (RQ2)

Evidence: **A** independent validation · **B** numerical verification / reproducibility · **C** illustrative.
Scripts `05`, `07`, `10`; research log E08–E10.

## 1. Problem definition
Bring three data sources onto one spatial frame and one timeline — the MRI anatomy (subject S01), video-derived
motion (OpenCap, a different person) and sEMG (UCI, a third person) — and drive the anatomy with them.
Sub-questions: (2.1) spatio-temporal alignment, (2.2) activation from sEMG and its relation to contraction,
(2.3) skeletal motion from video, (2.4) one integrated dynamic model.

## 2. Relevant state of the art
OpenSim (Delp et al., 2007; Seth et al., 2018) with the Rajagopal full-body model (Rajagopal et al., 2016);
MRI-informed personalization by landmark TPS (Stansfield et al., 2026, worked example used as reference);
OpenCap smartphone-video motion capture (Uhlrich et al., 2023); EMG processing guidelines (De Luca, 1997);
first-order activation dynamics (Zajac 1989; Thelen 2003); EMG-driven calibration (Sartori et al., 2012;
CEINMS, Pizzolato et al., 2015) — discussed as future work.

## 3. Selected methodology
| Component | Method | Alternative not selected (why) |
|---|---|---|
| Spatial personalization | bone-wise similarity ICP (two-stage, trimmed) + 3-D TPS of generic bone → MRI bone; muscle points/wrap centres warped | manual 3D-Slicer landmarks (Stansfield): not reproducible headless; the automatic version keeps the same TPS principle |
| Joint centres | femoral-head sphere fit (image-derived) replaces the generic HJC | generic scaled HJC (9.7 mm off) |
| MRI pose | hierarchical proximal→distal coordinate fit to registered bone frames | joint global least squares (dragged by foot model errors) |
| Motion | OpenCap processed trial; IK re-run for reproducibility; **joint-coordinate transfer** to the MRI model | marker-based IK of another person's markers on the MRI model (anatomically inconsistent) |
| EMG | band-pass 20–450 Hz, rule-based 60 Hz notch, rectification, 6 Hz envelope, peak normalization, 1st-order dynamics | MVC normalization (no MVC recorded) |

## 4. Input / output definitions
| Step | Input | Output |
|---|---|---|
| Registration (`05`) | generic Rajagopal bone VTP (m, body frame); MRI bone meshes (mm, LPS) | T_body→LPS (4×4, similarity), TPS controls, warped path points/wrap centres, landmark checks |
| OpenSim (`07`) | template .osim, registration, motion files | personalized .osim (m, not published), q_MRI, IK reproduction, per-frame body transforms, MTU lengths, moment arms |
| EMG (`10`) | UCI txt: 4 sEMG (mV, 1 kHz) + goniometer (deg) | e(t), a(t) ∈ [0,1] on a 50 Hz common timeline |
Frames: ground = OpenSim convention (x anterior, y superior, z right; m); `p_ground = M·(p_LPS − o)/1000`,
M rows (−P, +S, −L), o = registered pelvis origin.

## 5. Formulation
- Similarity: Umeyama (1991) closed form inside ICP (Besl & McKay, 1992); first 40 iterations rigid at the
  length-based scale, then isotropic scale free; 10 % trimming; symmetric correspondences.
- TPS: f(x) = A x + b + Σ w_i φ(|x − c_i|), φ(r) = r (3-D biharmonic), smoothing λ ∈ {30,10,3,1} with re-projection
  to the subject surface; 20 % of control points held out.
- Activation: da/dt = (e − a)/τ, τ = 15 ms if e > a else 50 ms.
- Distal muscle boundary: insertion point (vaslat_r-P3, patella-fixed) trajectory + minimal rotation aligning the
  line of action (`src/mimdt/boundary.py`).

## 6. Justification
Coordinate transfer preserves the *kinematic pattern* (what a squat or knee extension looks like) without
pretending that another person's markers fit S01's bones. TPS warps generic attachments smoothly with
bone shape; replacing the HJC by an image measurement removes the largest functional error found.

## 7. Implemented system
`05_register_bones_tps.py`, `07_opensim_personalize_motion.py`, `10_emg_activation.py`; outputs in
`results/personalization/`, `results/motion/`; browser assets `web/public/demo-data/{motion,signals}`.

## 8. Experimental setup
OpenCap public session 7272a71a (trial `squats`, 60 Hz, 198 frames; LaiUhlrich2022 scaled model);
UCI subject N1 seated knee extension (15.3 s); OpenSim 4.5.2.

## 9. Actual results
- Registration (A for landmarks): scales 0.96–0.99 (pelvis/femur/tibia), patella 0.87; similarity mean surface
  distance 1.6–3.1 mm → TPS 0.6–1.3 mm; TPS hold-out 0.2–1.4 mm. HJC error 9.7 mm (femur) / 11.2 mm (pelvis);
  knee 5.4 mm; ankle 4.2 mm.
- MRI-pose residuals (B): pelvis/femur 0; tibia 8.0 mm / 11.9°; patella 14 mm / 21°; foot > 30 mm.
- IK reproduction (B): RMSE ≤ 0.33° for all compared coordinates.
- Functional effect: VL MTU length 290 → 343 mm (0→90° knee), knee-extension moment arm 39 → 19 mm;
  personalized vs scaled-generic MTU length differs by 1.7 mm (mean).
- EMG (C): 60 Hz mains detected (peak ratio 37–366) and notched; VM activation vs seated gravitational demand
  cos(knee): r = 0.73 (0 ms), 0.83 (demand lags 290 ms); envelope cut-off dominates activation sensitivity
  (10 Hz vs 6 Hz: max 0.29 difference).

## 10. Observed problems and root causes
ICP scale drift (fixed by staging); joint-fit compromise caused by the foot (fixed hierarchically); `$WORK` not
mounted on GPU nodes (staging); velocity-based EMG correlation misleading (replaced by a physically motivated
demand proxy). See E08–E10.

## 11. Implemented solutions
As above; every transferred signal carries `cross_subject_transfer` provenance through to the web UI.

## 12. Remaining limitations
No same-subject motion/EMG → no measured temporal alignment between devices could be studied (UCI EMG and
goniometer share one clock; OpenCap has no EMG). Activation ≠ force. 1-DOF knee and pin ankle/subtalar joints
cannot reproduce S01's MRI bone configuration. Raw-video inference not reproduced.

## 13. Future directions
Same-session acquisition (calibrated video + mocap + sEMG incl. VL + MVC + dynamometer); cross-correlation or
hardware-trigger clock synchronization separated from electromechanical delay; CEINMS-style calibration;
MRI-derived tibiofemoral kinematics (multi-pose MRI) for a subject-specific knee.

## 14. References
Delp 2007 doi:10.1109/TBME.2007.901024 · Seth 2018 doi:10.1371/journal.pcbi.1006223 · Rajagopal 2016
doi:10.1109/TBME.2016.2586891 · Stansfield 2026 doi:10.1371/journal.pcbi.1014073 · Uhlrich 2023
doi:10.1371/journal.pcbi.1011462 · Besl & McKay 1992 doi:10.1109/34.121791 · Umeyama 1991 doi:10.1109/34.88573 ·
Bookstein 1989 doi:10.1109/34.24792 · De Luca 1997 doi:10.1123/jab.13.2.135 · Zajac FE, Crit Rev Biomed Eng
1989;17(4):359–411 · Thelen 2003 doi:10.1115/1.1531112 · Sartori 2012 doi:10.1371/journal.pone.0052618 ·
Pizzolato 2015 doi:10.1016/j.jbiomech.2015.09.021 · Sanchez & Sotelo, UCI EMG dataset doi:10.24432/C5ZW3P
