"""P4b/P5 — OpenSim functional personalization, MRI-pose fit, motion reproduction and transfer.

Runs in the OpenSim 4.5.2 container. Inputs: results/personalization/registration.json + warped points
(P4a), OpenCap squat trial (markers .trc, published IK .mot, scaled LaiUhlrich2022 model) and the UCI
seated knee-extension goniometer trace.
Steps
 1. Personalized Rajagopal model: per-body isotropic scale (similarity registration), muscle path points
    and wrap-object centres replaced by TPS-warped positions, hip joint centre replaced by the MRI
    femoral-head sphere fit (parent + child offsets). Bone geometry is NOT deformed during motion.
 2. MRI-pose fit: coordinates q* minimising the difference between model body frames (FK) and the
    registered MRI bone frames -> residuals quantify joint-model/anatomy consistency.
 3. OpenCap IK reproduction: OpenSim IK on the published marker trajectories with the published scaled
    model and OpenCap's IK setup; compare with the published .mot (reproducibility, Category B).
 4. Motion transfer (cross-subject): joint angles -> personalized model -> FK body transforms and
    musculotendon lengths/moment arms; the same for the generic (unpersonalized, scaled) model.
Outputs: results/motion/*.json|csv (published, small); personalized .osim in $MIMDT_WORK (not published).
"""
import json, os, copy, math, time
from pathlib import Path
import numpy as np
import opensim as osim
from scipy.optimize import least_squares

ROOT = Path(os.environ["MIMDT_ROOT"])
EXT = Path(os.environ["MIMDT_EXTERNAL"])
DATA = Path(os.environ["MIMDT_DATA"])
OSIM_T = EXT / "thin-plate-spline_personalised_muscoloskeletal_model/folder/example/templates/RajagopalModified_generic_copy.osim"
OC = DATA / "MIMDT_OpenCap_7272a71a" / "raw"
WOUT = Path(os.environ["MIMDT_WORK"]) / "personalization"
OUT = ROOT / "results" / "motion"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
REG_BODIES = ["pelvis", "femur_r", "tibia_r", "patella_r", "talus_r", "calcn_r"]
EXPORT_BODIES = ["pelvis", "femur_r", "tibia_r", "patella_r", "talus_r", "calcn_r", "toes_r"]
QUAD = ["vaslat_r", "vasmed_r", "vasint_r", "recfem_r"]


def T_of(body, state):
    X = body.getTransformInGround(state)
    R = np.array([[X.R().get(i, j) for j in range(3)] for i in range(3)])
    p = np.array([X.p().get(i) for i in range(3)])
    T = np.eye(4); T[:3, :3] = R; T[:3, 3] = p
    return T


def vec3(v):
    return osim.Vec3(float(v[0]), float(v[1]), float(v[2]))


def build_personalized(reg, warped, hjc_lps):
    model = osim.Model(str(OSIM_T))
    state = model.initSystem()
    frames = {}
    for b, v in reg["bodies"].items():
        T = np.array(v["T_body_m_to_LPS_mm"]); s = v["scale_mm_per_m"]
        frames[b] = (T[:3, :3] / s, T[:3, 3], s)
    # 1) isotropic per-body scale (talus/calcn/toes registered or inherited; other bodies: femur scale)
    ss = osim.ScaleSet()
    fem_s = frames["femur_r"][2] / 1000
    for i in range(model.getBodySet().getSize()):
        name = model.getBodySet().get(i).getName()
        f = frames[name][2] / 1000 if name in frames else (frames["calcn_r"][2] / 1000 if name == "toes_r" else fem_s)
        sc = osim.Scale(); sc.setSegmentName(name); sc.setScaleFactors(vec3([f, f, f])); sc.setApply(True)
        ss.cloneAndAppend(sc)
    model.scale(state, ss, True, -1.0)
    state = model.initSystem()
    to_body = lambda b, p_lps: frames[b][0].T @ (np.asarray(p_lps) - frames[b][1]) / 1000.0
    # 2) TPS path points
    n_pts = 0
    pp_index = {(p["muscle"], p["point"]): p for p in warped["path_points"]}
    for m in model.getMuscles():
        gp = m.getGeometryPath(); ps = gp.getPathPointSet()
        for k in range(ps.getSize()):
            pt = osim.PathPoint.safeDownCast(ps.get(k))
            key = (m.getName(), ps.get(k).getName())
            if pt is not None and key in pp_index and pp_index[key]["body"] in frames:
                pt.set_location(vec3(to_body(pp_index[key]["body"], pp_index[key]["lps_tps_mm"]))); n_pts += 1
    # 3) wrap object centres
    n_wr = 0
    wmap = {w["name"]: w for w in warped["wrap_objects"]}
    for i in range(model.getBodySet().getSize()):
        bd = model.getBodySet().get(i)
        wos = bd.getWrapObjectSet()
        for k in range(wos.getSize()):
            wo = wos.get(k)
            if wo.getName() in wmap and bd.getName() in frames:
                wo.set_translation(vec3(to_body(bd.getName(), wmap[wo.getName()]["lps_tps_mm"]))); n_wr += 1
    # 4) image-derived hip joint centre
    hip = model.getJointSet().get("hip_r")
    hip.upd_frames(0).set_translation(vec3(to_body("pelvis", hjc_lps)))
    hip.upd_frames(1).set_translation(vec3(to_body("femur_r", hjc_lps)))
    model.finalizeConnections()
    state = model.initSystem()
    return model, state, frames, {"tps_path_points_set": n_pts, "wrap_centres_set": n_wr, "hjc_pelvis_frame_m": to_body("pelvis", hjc_lps).tolist(),
                                  "hjc_femur_frame_m": to_body("femur_r", hjc_lps).tolist()}


def generic_scaled(frames):
    model = osim.Model(str(OSIM_T)); state = model.initSystem()
    ss = osim.ScaleSet(); fem_s = frames["femur_r"][2] / 1000
    for i in range(model.getBodySet().getSize()):
        name = model.getBodySet().get(i).getName()
        f = frames[name][2] / 1000 if name in frames else fem_s
        sc = osim.Scale(); sc.setSegmentName(name); sc.setScaleFactors(vec3([f, f, f])); sc.setApply(True); ss.cloneAndAppend(sc)
    model.scale(state, ss, True, -1.0)
    return model, model.initSystem()


def set_q(model, state, q):
    cs = model.getCoordinateSet()
    for name, val in q.items():
        c = cs.get(name)
        if not c.get_locked():
            c.setValue(state, float(val), False)
    model.assemble(state)
    model.realizePosition(state)


def mri_pose_fit(model, state, frames, o):
    target = {}
    for b in REG_BODIES:
        R, t, s = frames[b]
        G = np.eye(4); G[:3, :3] = M_LPS2G @ R; G[:3, 3] = M_LPS2G @ (t - o) / 1000.0
        target[b] = G
    bodies = {b: model.getBodySet().get(b) for b in REG_BODIES}
    # proximal-to-distal hierarchical fit: each joint's coordinates are fitted to its child body only,
    # so limitations of distal joint models (1-DOF knee, pin ankle/subtalar) cannot corrupt proximal joints.
    stages = [(["pelvis_tilt", "pelvis_list", "pelvis_rotation", "pelvis_tx", "pelvis_ty", "pelvis_tz"], ["pelvis"]),
              (["hip_flexion_r", "hip_adduction_r", "hip_rotation_r"], ["femur_r"]),
              (["knee_angle_r"], ["tibia_r"]),
              (["ankle_angle_r", "subtalar_angle_r"], ["talus_r", "calcn_r"])]
    q = {n: 0.0 for st in stages for n in st[0]}

    def resid_for(names, fit_b):
        def f(x):
            qq = dict(q); qq.update(zip(names, x)); set_q(model, state, qq)
            r = []
            for b in fit_b:
                T = T_of(bodies[b], state)
                r += list((T[:3, 3] - target[b][:3, 3]) * 1000.0)            # mm
                r += list((T[:3, :3] - target[b][:3, :3]).ravel() * 50.0)   # ~50 mm per unit rotation error
            return np.array(r)
        return f
    fit_b = [b for st in stages for b in st[1]]
    cs = model.getCoordinateSet()
    for names, fb in stages:
        lb = np.array([cs.get(n).getRangeMin() if not n.endswith(("tx", "ty", "tz")) else -np.inf for n in names])
        ub = np.array([cs.get(n).getRangeMax() if not n.endswith(("tx", "ty", "tz")) else np.inf for n in names])
        best = None
        for x0 in ([0.0] * len(names), [0.3 if not n.endswith(("tx", "ty", "tz")) else 0.0 for n in names],
                   [-0.3 if not n.endswith(("tx", "ty", "tz")) else 0.0 for n in names]):
            x0 = np.clip(np.array(x0, float), lb + 1e-6, ub - 1e-6)
            sol = least_squares(resid_for(names, fb), x0, method="trf", bounds=(lb, ub))  # anatomical coordinate ranges
            if best is None or sol.cost < best.cost:
                best = sol
        q.update(zip(names, best.x))
    names = list(q.keys())

    class _S: pass
    sol = _S(); sol.x = np.array([q[n] for n in names])
    q = dict(zip(names, sol.x)); set_q(model, state, q)
    res = {}
    for b in REG_BODIES:
        T = T_of(bodies[b], state)
        dR = T[:3, :3].T @ target[b][:3, :3]
        ang = math.degrees(math.acos(np.clip((np.trace(dR) - 1) / 2, -1, 1)))
        res[b] = {"translation_err_mm": float(np.linalg.norm(T[:3, 3] - target[b][:3, 3]) * 1000), "rotation_err_deg": ang,
                  "used_in_fit": b in fit_b}
    return q, res, target


def read_mot(path):
    lines = open(path).read().splitlines()
    i = next(k for k, l in enumerate(lines) if l.strip() == "endheader")
    cols = lines[i + 1].split("\t")
    data = np.array([[float(x) for x in l.split()] for l in lines[i + 2:] if l.strip()])
    deg = any("inDegrees=yes" in l for l in lines[:i])
    return cols, data, deg


def ik_reproduction():
    trc = next(OC.glob("squats__marker_data__*.trc")); mot = next(OC.glob("squats__ik_results__*.mot"))
    mdl = next(OC.glob("neutral__opensim_model__*.osim"))
    setup = EXT / "opencap-core/opensimPipeline/IK/Setup_IK_shoulder.xml"
    WOUT.mkdir(parents=True, exist_ok=True)
    ik = osim.InverseKinematicsTool(str(setup))
    model = osim.Model(str(mdl)); model.initSystem()
    ik.setModel(model)
    ik.set_marker_file(str(trc))
    tr = osim.TimeSeriesTableVec3(str(trc))
    times = tr.getIndependentColumn()
    ik.setStartTime(times[0]); ik.setEndTime(times[-1])
    out = WOUT / "squats_ik_reproduced.mot"
    ik.set_output_motion_file(str(out)); ik.set_report_errors(True); ik.set_results_directory(str(WOUT))
    # keep only marker tasks present in the trc
    labels = set(tr.getColumnLabels()); ts = ik.getIKTaskSet()
    missing = [ts.get(i).getName() for i in range(ts.getSize()) if ts.get(i).getName() not in labels and ts.get(i).getApply()]
    for nm in missing:
        ts.get(nm).setApply(False)
    t0 = time.time(); ok = ik.run(); dt = time.time() - t0
    c1, d1, _ = read_mot(mot); c2, d2, _ = read_mot(out)
    rep = {"setup": setup.name, "model": mdl.name, "success": bool(ok), "runtime_s": round(dt, 2), "disabled_tasks_missing_in_trc": missing,
           "n_frames": int(len(d2)), "per_coordinate_rmse_deg": {}}
    for name in ["hip_flexion_r", "hip_adduction_r", "hip_rotation_r", "knee_angle_r", "ankle_angle_r", "pelvis_tilt", "hip_flexion_l", "knee_angle_l"]:
        if name in c1 and name in c2:
            a = np.interp(d2[:, 0], d1[:, 0], d1[:, c1.index(name)]); b = d2[:, c2.index(name)]
            rep["per_coordinate_rmse_deg"][name] = float(np.sqrt(np.mean((a - b) ** 2)))
    errf = WOUT / "_ik_marker_errors.sto"
    if errf.exists():
        ce, de, _ = read_mot(errf)
        if "marker_error_RMS" in ce:
            rep["marker_rms_m"] = {"mean": float(de[:, ce.index("marker_error_RMS")].mean()), "max": float(de[:, ce.index("marker_error_RMS")].max())}
    return rep


def load_uci(path, fs=1000.0):
    rows = []
    for l in open(path, encoding="latin1"):
        p = l.split()
        if len(p) == 5:
            try:
                rows.append([float(x) for x in p])
            except ValueError:
                pass
    d = np.array(rows)
    return np.arange(len(d)) / fs, d


def mapped_muscles(model):
    """Right-side OpenSim muscles referenced by configs/anatomy_mapping.csv and present in the model."""
    import csv
    names = set()
    for r in csv.DictReader(open(ROOT / "configs/anatomy_mapping.csv")):
        for n in r["opensim"].split("|"):
            n = n.strip()
            if n.endswith("_r") and " " not in n:
                names.add(n)
    have = {model.getMuscles().get(i).getName() for i in range(model.getMuscles().getSize())}
    return sorted(names & have)


def sample_motion(model, state, seq_q, times, gmodel=None, gstate=None):
    bodies = {b: model.getBodySet().get(b) for b in EXPORT_BODIES}
    allm = mapped_muscles(model)
    musc = {m: model.getMuscles().get(m) for m in allm}
    knee = model.getCoordinateSet().get("knee_angle_r"); hipf = model.getCoordinateSet().get("hip_flexion_r")
    out = {"time": [], "q": {k: [] for k in seq_q[0]}, "bodies": {b: [] for b in EXPORT_BODIES},
           "mtu_length_m": {m: [] for m in allm}, "knee_moment_arm_m": {m: [] for m in allm}, "hip_flexion_moment_arm_m": {m: [] for m in allm},
           "vl_knee_moment_arm_m": [], "generic_vl_mtu_length_m": [],
           "moment_arm_convention": "OpenSim computeMomentArm about knee_angle_r (flexion positive) and hip_flexion_r; negative knee value = extensor"}
    for t, q in zip(times, seq_q):
        set_q(model, state, q)
        out["time"].append(float(t))
        for k, v in q.items(): out["q"][k].append(float(v))
        for b, bd in bodies.items():
            T = T_of(bd, state); out["bodies"][b].append(T[:3, :].ravel().round(7).tolist())
        for m, mm in musc.items():
            out["mtu_length_m"][m].append(float(mm.getLength(state)))
            gp = mm.getGeometryPath()
            out["knee_moment_arm_m"][m].append(float(gp.computeMomentArm(state, knee)))
            out["hip_flexion_moment_arm_m"][m].append(float(gp.computeMomentArm(state, hipf)))
        out["vl_knee_moment_arm_m"].append(float(musc["vaslat_r"].getGeometryPath().computeMomentArm(state, knee)))
        if gmodel is not None:
            set_q(gmodel, gstate, q)
            out["generic_vl_mtu_length_m"].append(float(gmodel.getMuscles().get("vaslat_r").getLength(gstate)))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True); WOUT.mkdir(parents=True, exist_ok=True)
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    warped = json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))
    hjc = np.array(reg["image_landmarks_lps_mm"]["hjc"])
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    model, state, frames, info = build_personalized(reg, warped, hjc)
    model.printToXML(str(WOUT / "MIMDT_UM-S01_rajagopal_personalized.osim"))
    gmodel, gstate = generic_scaled(frames)
    q_mri, mri_res, _ = mri_pose_fit(model, state, frames, o)
    rep = {"personalization": info, "mri_pose_q": {k: (v if k.endswith(("tx", "ty", "tz")) else math.degrees(v)) for k, v in q_mri.items()},
           "mri_pose_q_units": "deg for rotations, m for pelvis translations", "mri_pose_residuals": mri_res}
    print(json.dumps(rep, indent=1))
    # ---- OpenCap IK reproduction ----
    try:
        rep["opencap_ik_reproduction"] = ik_reproduction()
    except Exception as e:
        rep["opencap_ik_reproduction"] = {"success": False, "error": repr(e)}
    print(json.dumps(rep["opencap_ik_reproduction"], indent=1))
    # ---- motion 1: OpenCap squat joint angles -> personalized model (cross-subject transfer) ----
    cols, d, deg = read_mot(next(OC.glob("squats__ik_results__*.mot")))
    conv = (lambda x: math.radians(x)) if deg else (lambda x: x)
    oc_meta = json.load(open(OC / "session_public_meta.json"))
    names = ["pelvis_tilt", "pelvis_list", "pelvis_rotation", "hip_flexion_r", "hip_adduction_r", "hip_rotation_r", "knee_angle_r", "ankle_angle_r", "subtalar_angle_r"]
    seq, tvec = [], d[:, 0] - d[0, 0]
    for row in d:
        q = {n: conv(row[cols.index(n)]) for n in names}
        # pelvis: keep MRI-pose position (translations are subject-size specific); orientation from OpenCap
        q.update(pelvis_tx=q_mri["pelvis_tx"], pelvis_ty=q_mri["pelvis_ty"], pelvis_tz=q_mri["pelvis_tz"])
        seq.append(q)
    sq = sample_motion(model, state, seq, tvec, gmodel, gstate)
    sq.update(id="opencap_squats", label="Squats — OpenCap public session (video-derived IK), transferred to the MRI subject",
              provenance=["measured_motion", "cross_subject_transfer"], fps=float(1 / np.median(np.diff(tvec))),
              source_subject={"height_m": oc_meta["meta"]["subject"].get("height"), "mass_kg": oc_meta["meta"]["subject"].get("mass")},
              notes="Joint angles transferred; pelvis translation fixed at MRI-pose position (no global translation transfer).")
    json.dump(sq, open(OUT / "motion_opencap_squats.json", "w"))
    # ---- motion 2: UCI seated knee extension (goniometer), synchronised with EMG of the same recording ----
    t, u = load_uci(DATA / "MIMDT_UCI_EMG_LowerLimb_278" / "extracted" / "N_TXT" / "1Nsen.txt") if (DATA / "MIMDT_UCI_EMG_LowerLimb_278" / "extracted").exists() else load_uci(Path(os.environ["MIMDT_WORK"]) / "extracted/uci/SEMG_DB1/N_TXT/1Nsen.txt")
    step = 20  # 1000 Hz -> 50 Hz (the goniometer's native rate)
    tk, knee_deg = t[::step], u[::step, 4]
    seq2 = []
    for kd in knee_deg:
        q = {"pelvis_tilt": 0.0, "pelvis_list": 0.0, "pelvis_rotation": 0.0, "hip_flexion_r": math.radians(90.0),
             "hip_adduction_r": 0.0, "hip_rotation_r": 0.0, "knee_angle_r": math.radians(kd), "ankle_angle_r": 0.0, "subtalar_angle_r": 0.0,
             "pelvis_tx": q_mri["pelvis_tx"], "pelvis_ty": q_mri["pelvis_ty"], "pelvis_tz": q_mri["pelvis_tz"]}
        seq2.append(q)
    se = sample_motion(model, state, seq2, tk, gmodel, gstate)
    se.update(id="uci_seated_extension", label="Seated knee extension — UCI sEMG dataset subject N1 (goniometer)",
              provenance=["measured_motion", "cross_subject_transfer"], fps=50.0,
              notes="Knee flexion from goniometer (deg, assumed 0 = full extension, flexion positive). Hip flexion fixed at 90 deg "
                    "(seated protocol assumption); other joints neutral.")
    json.dump(se, open(OUT / "motion_uci_seated_extension.json", "w"))
    # VL MTU length vs knee angle (personalized vs generic) for the report
    kgrid = np.radians(np.arange(0, 121, 5))
    curves = {"knee_deg": np.degrees(kgrid).tolist(), "personalized": [], "generic_scaled": [], "personalized_moment_arm_m": []}
    for k in kgrid:
        q = dict(q_mri); q.update(hip_flexion_r=0.0, hip_adduction_r=0.0, hip_rotation_r=0.0, knee_angle_r=k, ankle_angle_r=0.0)
        set_q(model, state, q); set_q(gmodel, gstate, q)
        curves["personalized"].append(float(model.getMuscles().get("vaslat_r").getLength(state)))
        curves["generic_scaled"].append(float(gmodel.getMuscles().get("vaslat_r").getLength(gstate)))
        curves["personalized_moment_arm_m"].append(float(model.getMuscles().get("vaslat_r").getGeometryPath().computeMomentArm(state, model.getCoordinateSet().get("knee_angle_r"))))
    rep["vl_mtu_curves"] = curves
    # ---- reference (MRI-pose) FK body transforms and knee sweep of the patella relative to the femur ----
    set_q(model, state, q_mri)
    ref_bodies = {b: T_of(model.getBodySet().get(b), state)[:3, :].round(8).tolist() for b in EXPORT_BODIES}
    sweep = {"knee_deg": [], "patella_in_femur": [], "tibia_in_femur": [], "vl_mtu_length_m": [],
             "note": "FK of the personalized model with hip/ankle at MRI-pose values; transforms are 3x4 row-major, femur frame"}
    for kd in np.arange(0.0, 120.01, 2.5):
        q = dict(q_mri); q["knee_angle_r"] = math.radians(kd); set_q(model, state, q)
        Tf = T_of(model.getBodySet().get("femur_r"), state); Tfi = np.linalg.inv(Tf)
        sweep["knee_deg"].append(float(kd))
        sweep["patella_in_femur"].append((Tfi @ T_of(model.getBodySet().get("patella_r"), state))[:3, :].round(8).tolist())
        sweep["tibia_in_femur"].append((Tfi @ T_of(model.getBodySet().get("tibia_r"), state))[:3, :].round(8).tolist())
        sweep["vl_mtu_length_m"].append(float(model.getMuscles().get("vaslat_r").getLength(state)))
    sweep["reference_pose_bodies"] = ref_bodies; sweep["knee_mri_deg"] = math.degrees(q_mri["knee_angle_r"])
    json.dump(sweep, open(OUT / "knee_sweep.json", "w"), indent=1)
    for f in ["motion_opencap_squats.json", "motion_uci_seated_extension.json"]:
        d = json.load(open(OUT / f)); d["reference_pose_bodies"] = ref_bodies; json.dump(d, open(OUT / f, "w"))
    rep["vl_mtu_personalized_minus_generic_mm"] = {"mean": float(np.mean(np.subtract(curves["personalized"], curves["generic_scaled"])) * 1000),
                                                   "max_abs": float(np.max(np.abs(np.subtract(curves["personalized"], curves["generic_scaled"]))) * 1000)}
    json.dump(rep, open(OUT / "opensim_report.json", "w"), indent=1)
    print("squat frames", len(sq["time"]), "extension frames", len(se["time"]))
    print(json.dumps({k: rep[k] for k in ["vl_mtu_personalized_minus_generic_mm"]}, indent=1))


if __name__ == "__main__":
    main()
