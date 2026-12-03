# 8–12 week R&D roadmap (measurable milestones)

| Weeks | Milestone | Acceptance criteria |
|---|---|---|
| 1–2 | Protocol + ethics-ready acquisition plan; pilot session (1 subject): MRI (Dixon + T2 FS), video+mocap, sEMG+MVC, dynamometer, ultrasound | all streams recorded with a shared trigger; clock offset < 2 ms measured |
| 2–3 | Same-subject pipeline rerun (V1 code) | video IK vs mocap knee RMSE reported; HJC from MRI vs functional HJC < 15 mm |
| 3–4 | Tendon/aponeurosis segmentation (semi-automatic labels on pilot + public data) | quadriceps tendon Dice ≥ 0.75 vs expert on held-out slices |
| 4–6 | VL+VI+RF+ITB multi-muscle FEM with sliding contact; aponeurosis attachments | a = 1.0 converges; |ΔV/V| < 1 %; no inverted elements; contact penetration < 0.5 mm |
| 5–7 | Inverse material calibration with ultrasound + dynamometer at 3 angles × 4 levels | VL thickness error ≤ inter-session variability; force error < 15 % |
| 6–8 | EMG-driven calibration (CEINMS-style) | knee moment from EMG within 20 % RMS of dynamometer |
| 8–10 | FEM-supervised surrogate (pose, activation, shape) → vertex offsets, trained on simulated states | held-out-state surface error < 2 mm; ≥ 60 fps in browser on integrated GPU (measured) |
| 10–12 | Small cohort (n ≈ 5–10) leave-subject-out evaluation; web demo v2 | per-layer metrics reported per subject; generalization gaps quantified, not assumed |
