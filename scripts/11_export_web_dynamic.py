"""P9 — Export motion, deformation and FEM results as compact browser assets + FEM summary metrics.

Motion: per-body delta transforms Δ_b(t) = F_b(t)·F_b(ref)^-1 (ground→ground, w.r.t. the MRI pose) so that every
mesh (bones in body frames with MRI-pose node matrices, soft tissue in ground) is posed by node = Δ_b(t)·node_MRI.
Deformation lab: geometric (Model A) knee sweep, FEM (Model B) states and per-vertex A–B differences, all in the
femur frame. Raw scientific outputs stay in $MIMDT_WORK; only derived, decimated data are written to web/.
"""
import json, os, glob, re, shutil
from pathlib import Path
import numpy as np
import trimesh

from mimdt import ROOT
from mimdt import meshing as M

W = Path(os.environ["MIMDT_WORK"])
MOT, DEF = ROOT / "results/motion", ROOT / "results/deformation"
WEB = ROOT / "web/public/demo-data"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
FOOT = {"navicular": "calcn_r", "cuboid": "calcn_r", "lateral_cuneiform": "calcn_r", "intermediate_cuneiform": "calcn_r",
        "medial_cuneiform": "calcn_r", "calcaneus": "calcn_r", "talus": "talus_r", "phalanges": "toes_r"}
BONES = {"pelvis": "pelvis", "femur": "femur_r", "tibia": "tibia_r", "fibula": "tibia_r", "patella": "patella_r", **FOOT}


def body_of_structures(anat):
    """Bones -> their OpenSim body; soft tissue -> body of the nearest bone centroid (visual orientation only)."""
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    cent = {}
    for s in anat["structures"]:
        p = W / "meshes/reference" / f"{s['id']}.vtp"
        if p.exists():
            V, _ = M.poly_arrays(M.read_vtp(p, triangulate=False)); cent[s["id"]] = (V.mean(0) - o) @ M_LPS2G.T / 1000
    bc = {b: cent[b] for b in BONES if b in cent}
    out = {}
    for s in anat["structures"]:
        sid = s["id"]
        if sid in BONES: out[sid] = BONES[sid]
        elif sid in cent:
            nb = min(bc, key=lambda b: np.linalg.norm(cent[sid] - bc[b])); out[sid] = BONES[nb]
        elif sid.startswith("grp_") or sid == "plantaris":
            out[sid] = "tibia_r" if sid != "grp_gemelli_quadratus_femoris" else "femur_r"
    return out


def export_motion(anat, geo):
    seqs = []
    bos = body_of_structures(anat)
    for f, key, label_extra, emg in [("motion_opencap_squats.json", "opencap_squats", "", None),
                                     ("motion_uci_seated_extension.json", "uci_seated_extension", "", "signals/emg_uci_n1_seated.json")]:
        d = json.load(open(MOT / f))
        ref = {b: T34(v) for b, v in d["reference_pose_bodies"].items()}
        deltas = {b: [(T34(x) @ np.linalg.inv(ref[b]))[:3, :].ravel().round(6).tolist() for x in arr] for b, arr in d["bodies"].items()}
        gs = geo["sequences"][key]
        n = len(d["time"]); step = round(n / gs["n_frames"]) if gs["n_frames"] else 1
        out = {"id": key, "label": d["label"], "provenance": d["provenance"], "notes": d["notes"],
               "time": [round(t, 4) for t in d["time"]],
               "q": {k: np.degrees(np.array(v)).round(3).tolist() for k, v in d["q"].items() if not k.endswith(("tx", "ty", "tz"))},
               "deltas": deltas, "body_of_structure": bos,
               "vl": {"bin": gs["bin"], "scale": gs["quantization_scale_m"], "n_frames": gs["n_frames"], "frame_step": step},
               "mtu_length_mm": (np.array(d["mtu_length_m"]["vaslat_r"]) * 1000).round(3).tolist(),
               "vl_moment_arm_mm": (np.array(d["vl_knee_moment_arm_m"]) * 1000).round(3).tolist(), "emg": emg,
               "muscles": {m: {"mtu_length_mm": (np.array(d["mtu_length_m"][m]) * 1000).round(2).tolist(),
                               "knee_moment_arm_mm": (np.array(d["knee_moment_arm_m"][m]) * 1000).round(2).tolist(),
                               "hip_flexion_moment_arm_mm": (np.array(d["hip_flexion_moment_arm_m"][m]) * 1000).round(2).tolist()}
                           for m in d.get("knee_moment_arm_m", {})},
               "muscle_note": "OpenSim path geometry of the MRI-personalized Rajagopal model (TPS-warped attachment priors). "
                              "Knee moment arm sign: negative = knee extensor (knee_angle_r is flexion-positive). Muscle force was NOT computed.",
               "source_note": ("Motion of a DIFFERENT person (OpenCap public example, video-derived IK; 1.96 m, 80 kg) re-targeted to the MRI "
                               "subject's personalized skeleton by joint angles. Raw videos are not redistributed. No EMG exists for this trial."
                               if key == "opencap_squats" else
                               "Knee goniometer + sEMG of a DIFFERENT person (UCI dataset, subject N1, seated knee extension; CC BY 4.0), recorded "
                               "synchronously by one device. Hip flexion 90° is a protocol assumption. VM activation is used as the VL proxy.")}
        (WEB / "motion").mkdir(parents=True, exist_ok=True)
        json.dump(out, open(WEB / "motion" / f"{key}.json", "w"))
        seqs.append({"id": key, "label": d["label"], "file": f"motion/{key}.json", "provenance": d["provenance"], "n_frames": n,
                     "duration_s": d["time"][-1]})
    return seqs


def parse_state(path):
    hdr, pts, surf = {}, [], False
    for line in open(path):
        if line.strip() == "surface": surf = True; continue
        if surf: pts.append([float(x) for x in line.split()])
        else:
            k, *v = line.split(); hdr[k] = v[0] if len(v) == 1 else v
    return hdr, np.array(pts)


def export_fem(V0_fem, Tf_ref, geo_knee, geo_V):
    runs = W / "fem/vl_runs/main"
    idx = [l.strip() for l in open(runs / "runs_index.txt")] if (runs / "runs_index.txt").exists() else []
    states, P = [], []
    Tfi = np.linalg.inv(Tf_ref)
    files = sorted(glob.glob(str(runs / "act_a*_hold.txt"))) + sorted(glob.glob(str(runs / "knee_a0.0_knee*.txt"))) + sorted(glob.glob(str(runs / "knee_a0.2_*.txt")))
    for fp in files:
        if fp.endswith("_log.txt"): continue
        h, X = parse_state(fp)
        Xf = X @ Tfi[:3, :3].T + Tfi[:3, 3]
        run = Path(fp).stem
        kd = float(h["knee_deg"]); a = float(h["activation"])
        if any(abs(s["knee_deg"] - round(kd)) < 1e-6 and abs(s["activation"] - a) < 1e-9 for s in states):
            continue  # identical (knee, activation) state already present (e.g. knee sweep 'hold' == act sweep)
        tf = np.array(h["tendon_force_N"], float); rp = np.array(h["reaction_prox_N"], float)
        states.append({"index": len(P), "run": run, "activation": a, "knee_deg": float(round(kd)),
                       "metrics": {"volume_change_rel": float(h["volume_change_rel"]), "tendon_force_N": float(np.linalg.norm(tf)),
                                   "reaction_prox_N": float(np.linalg.norm(rp)), "max_node_disp_mm": float(h["max_node_disp_m"]) * 1000,
                                   "min_detF": float(h["min_detF"]), "max_detF": float(h["max_detF"]), "max_node_speed_mps": float(h["max_node_speed_mps"]),
                                   "inverted_elements": int(h["inverted_elements"]), "max_vonmises_kPa": float(h["max_vonmises_Pa"]) / 1000,
                                   "surface_disp_mean_mm": float(np.linalg.norm(Xf - V0_fem, axis=1).mean() * 1000)}})
        P.append(Xf.astype(np.float32))
    (WEB / "deformation").mkdir(parents=True, exist_ok=True)
    if P:
        np.concatenate([p.ravel() for p in P]).astype(np.float32).tofile(WEB / "deformation/fem_states.bin")
    comp = []
    for s in states:
        if s["activation"] == 0.0 and s["knee_deg"] > 0:
            gi = int(np.argmin(np.abs(np.array(geo_knee) - s["knee_deg"])))
            d = np.linalg.norm(geo_V[gi] - P[s["index"]], axis=1) * 1000
            comp.append({"knee_deg": s["knee_deg"], "rms_mm": float(np.sqrt((d ** 2).mean())), "p95_mm": float(np.percentile(d, 95)),
                         "max_mm": float(d.max()), "per_vertex_mm": d.round(2).tolist()})
    failed = [l for l in idx if "FAILED" in l]
    return states, comp, failed, idx


def beam_summary():
    rows = []
    for fp in sorted(glob.glob(str(W / "fem/beam/*.txt"))):
        h = {}
        for line in open(fp):
            k, *v = line.split(); h[k] = v
        rows.append({"run": Path(fp).stem, **{k: (v[0] if len(v) == 1 else v) for k, v in h.items()}})
    return rows


def main():
    anat = json.load(open(WEB / "anatomy/anatomy.json"))
    geo = json.load(open(DEF / "geometric_model.json"))
    seqs = export_motion(anat, geo)
    sw = json.load(open(MOT / "knee_sweep.json"))
    Tf_ref = T34(sw["reference_pose_bodies"]["femur_r"]); Tp_ref = T34(sw["reference_pose_bodies"]["patella_r"])
    z = np.load(W / "fem/vl/geometric_knee_sweep.npz")
    V0 = z["V0"]; GV = z["V_femur_frame"]; gk = z["knee_deg"].tolist()
    D = GV - V0[None]; s = float(np.abs(D).max() / 32000 + 1e-12); q = np.round(D / s).astype(np.int16)
    q.tofile(WEB / "deformation/geometric_knee.bin")
    states, comp, failed, idx = export_fem(V0, Tf_ref, gk, GV)
    Pref = np.linalg.inv(Tf_ref) @ Tp_ref
    pdelta = [(T34(P) @ np.linalg.inv(Pref))[:3, :].ravel().round(7).tolist() for P in sw["patella_in_femur"]]
    # lab bones (femur frame): femur + patella, decimated
    reg = json.load(open(ROOT / "results/personalization/registration.json")); o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    scene = trimesh.Scene(); Tfi = np.linalg.inv(Tf_ref)
    for name, nt in [("femur", 9000), ("patella", 1500)]:
        poly = M.read_vtp(W / f"meshes/reference/{name}.vtp", triangulate=False); poly = M.decimate(poly, 1 - nt / poly.GetNumberOfPolys())
        Vv, F = M.poly_arrays(poly); Vg = (Vv - o) @ M_LPS2G.T / 1000; Vf = Vg @ Tfi[:3, :3].T + Tfi[:3, 3]
        scene.add_geometry(trimesh.Trimesh(Vf.astype(np.float32), F, process=False), node_name=name, geom_name=name)
    (WEB / "deformation/lab_bones.glb").write_bytes(scene.export(file_type="glb"))
    lab = {"bones_glb": "deformation/lab_bones.glb",
           "geometric": {"knee_deg": gk, "bin": "deformation/geometric_knee.bin", "scale": s,
                         "metrics": [{k: v for k, v in m.items()} for m in geo["knee_sweep"]]},
           "fem": {"available": len(states) > 0, "bin": "deformation/fem_states.bin", "states": states, "failed_runs": failed,
                   "reason": None if states else "FEM results unavailable"},
           "comparison": comp, "patella_in_femur": {"knee_deg": sw["knee_deg"], "delta": pdelta},
           "frame": "femur frame of the personalized OpenSim model at the MRI pose (m)"}
    json.dump(lab, open(WEB / "deformation/deform_lab.json", "w"))
    fem_sum = {"vl_runs_index": idx, "states": [{k: v for k, v in st.items()} for st in states], "geometry_vs_fem": [{k: v for k, v in c.items() if k != "per_vertex_mm"} for c in comp],
               "failed_runs": failed, "beam_verification": beam_summary()}
    json.dump(fem_sum, open(DEF / "fem_summary.json", "w"), indent=1)
    (WEB / "figures").mkdir(exist_ok=True)
    for fig in glob.glob(str(ROOT / "results/figures/*.png")):
        if "FAILED" not in fig: shutil.copy(fig, WEB / "figures" / Path(fig).name)
    json.dump({"sequences": seqs}, open(WEB / "motion/index.json", "w"), indent=1)
    print("motion sequences", [x["id"] for x in seqs], "fem states", len(states), "comparisons", [(c["knee_deg"], round(c["rms_mm"], 1)) for c in comp], "failed", failed)


if __name__ == "__main__":
    main()
