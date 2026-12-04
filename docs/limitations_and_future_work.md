# Limitations and future work

## Limitations (V1.0, evidence-based)
1. **Cross-subject data:** MRI (S01), motion (OpenCap subject), EMG (UCI N1) are three different people.
2. **Segmentation scope:** no tendon/ligament/cartilage model; merged labels (EDL+EHL, gemelli+QF); ilium-only pelvis.
3. **Reference uncertainty:** published label versions differ (median Dice 0.956; ligaments 0.50–0.70).
4. **Attachments:** contact proxies and TPS-warped atlas points, not image-confirmed insertions.
5. **Joint models:** 1-DOF knee and pin ankle/subtalar cannot reproduce S01's MRI configuration (tibia 8 mm/12°; foot > 30 mm).
6. **Fibres and materials:** Laplacian prior, no DTI; c10 and tendon stiffness are priors (sensitivity reported).
7. **FEM:** single VL with frictionless compliant contact against the femur and a rigid (passive) VI obstacle (V3, E19); no fascia, no deformable VL–VI coupling; passive tendon forces with the rigid VI are mostly contact forces (167.9 N at 25° vs 13.6 N without the VI; up to 970 N in the deep squat, whose end state is a contact artefact with VI penetration up to 4.9 mm, E25); hard contact failed under knee motion; linear tets with element-wise soft incompressibility allow local volume changes up to 18–30 % at a few nodes. The rigid distal plate causes a strain concentration (worst element J 0.035 on the full trace) that does not converge under refinement; a re-run of the full trace differs by up to 4.7 mm RMS in one window (E25). V1 states (lab) penetrate VI by up to 14.6 mm and are labelled as such. *V5 (E30):* replacing the rigid distal plate by a distributed attachment removes the extreme element compression (worst J 0.035 → 0.28) and most of the passive tendon load without changing the paired effect (16.63 mm); a deformable VI with image-proxy attachments could not be solved (VI inversion during the patellar excursion) and needs an explicit aponeurosis/tendon model.
8. **No dynamic ground truth:** deformation is Category B/C only.
9. **Generalization:** not demonstrated (one case).
10. **Browser:** precomputed states only; integrated-GPU performance not measured (only headless Chromium with SwiftShader software rendering).
11. **Project plan:** effort, cost and sample-size figures on the website and in `project_management.md` are planning assumptions, not quotations or power analyses; ethics approval and lab access may not fit the 12-week PoC.

## Practical next solutions
| Problem | Next step |
|---|---|
| Fine-grained & tendon segmentation | label a small multi-subject set (tendons/aponeuroses), train region-specific 3-D models; topology checks |
| Ambiguous boundaries / low resolution | multi-contrast input (Dixon W + T2 FS), boundary/SDF losses, validated super-resolution against high-res scans |
| Attachments | aponeurosis/tendon segmentation + ultrasound-guided insertion areas; replace contact proxies |
| Fibre architecture | DTI tractography (or ultrasound pennation) to constrain the Laplacian field |
| Material parameters | inverse FEM fitted to ultrasound thickness + dynamometer force at several contraction levels |
| Video/EMG sync | hardware trigger or shared clock; estimate electromechanical delay separately |
| Excitation → force | CEINMS-style calibration with MVC-normalized EMG and joint moments |
| Multi-muscle interaction / sliding | quadriceps + ITB FEM with sliding contact; fascia as membrane |
| FEM efficiency | FEM-supervised neural surrogate f(pose, activation, shape) → vertex offsets; reduced-order bases |
| Generalization | cohort study with leave-subject-out evaluation (docs/04) |

## Minimum acquisition protocol (priority order)
1. Static 3D MRI (Dixon, ≤1 mm) + T2 FS of the thigh/knee — anatomy, interfaces.
2. Same-session calibrated multi-view video **and** marker mocap — validate video kinematics on the MRI subject.
3. sEMG incl. VL, VM, RF, hamstrings, with MVC — subject-specific excitation.
4. Isokinetic/isometric dynamometry at 3 knee angles × 4 contraction levels — force calibration.
5. B-mode ultrasound of VL (thickness, pennation, fascicle length) synchronised with 3–4 — local deformation validation without dynamic MRI.
6. DTI (optional) — fibre directions. 7. MRI at 2–3 knee angles (optional) — whole-muscle 3-D deformation validation.
Item 5 validates **local** deformation; only item 7 tests the full 3-D field.
