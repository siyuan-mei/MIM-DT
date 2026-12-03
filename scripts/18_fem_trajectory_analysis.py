"""E17-E21 — Analysis of driven FEM runs (VLFemTrajectory) and export of homepage clips.

Per run (all frames or every `step`-th): element det F (J) and nodal (patch-averaged) J distributions, inverted elements,
fibre stretch lambda_f = |F f0| and current fibre direction F f0/|F f0| (angle to the current line of action; the Laplace
field f0 is a rule-based PRIOR), belly cross-sectional area and thickness at fixed femur-frame heights, proximal / distal
attachment residuals, force balance (support + tendon spring + contact), signed penetration into femur / VI obstacle and
cumulative tangential slip of contacting surface vertices. Comparisons use a best-fit proper rigid transform (det +1).
Clips: VL surface frames as int16 displacements from V0 (femur frame), round-trip error checked against the solver output.

Usage: python scripts/18_fem_trajectory_analysis.py <matrix_dir_name> [--clips spec.json] [--step N]
"""
import json, os, sys, argparse
from pathlib import Path
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[1]
W = Path(os.environ["MIMDT_WORK"]); FV = W / "fem/vl"
WEB = ROOT / "web/public/demo-data"; RES = ROOT / "results/deformation"
SURF = json.load(open(WEB / "deformation/vl_surface.json"))
TF = np.vstack([np.array(SURF["femur_ref_pose"]), [0, 0, 0, 1]]); TFI = np.linalg.inv(TF)
NODES = np.loadtxt(FV / "nodes.txt"); ELEMS = np.loadtxt(FV / "elems.txt").astype(int); FIB = np.loadtxt(FV / "fibres.txt")
S2F = np.loadtxt(FV / "surface_to_fem.txt").astype(int).ravel(); TRIS = np.array(SURF["F"])
V0F = np.array(SURF["V0_femur_frame"])


def to_femur(X): return X @ TFI[:3, :3].T + TFI[:3, 3]


def kabsch(A, B):
    ca, cb = A.mean(0), B.mean(0); H = (A - ca).T @ (B - cb); U, S, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T)); R = Vt.T @ np.diag([1, 1, d]) @ U.T
    return R, cb - R @ ca


def rigid_res(A, B, mask=None):
    R, t = kabsch(A, B); r = np.linalg.norm(A @ R.T + t - B, axis=1) * 1e3
    out = {"rms_mm": float(np.sqrt((r ** 2).mean())), "p95_mm": float(np.percentile(r, 95)), "max_mm": float(r.max()),
           "rot_deg": float(np.degrees(np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1)))), "trans_mm": float(np.linalg.norm(t) * 1e3)}
    if mask is not None:
        for k, m in mask.items(): out[f"{k}_rms_mm"] = float(np.sqrt((r[m] ** 2).mean())) if m.any() else None
    return out


# ---------------------------------------------------------------- rest-state quantities
DX = np.stack([NODES[ELEMS[:, i]] - NODES[ELEMS[:, 0]] for i in (1, 2, 3)], axis=2)    # (m,3,3) columns
DXI = np.linalg.inv(DX); V_REST = np.abs(np.linalg.det(DX)) / 6
NODE_VOL0 = np.zeros(len(NODES)); np.add.at(NODE_VOL0, ELEMS.ravel(), np.repeat(V_REST / 4, 4))
SURF_IDX = np.arange(len(S2F))
z = np.load(FV / "vl_sim.npz"); PROX_S, DIST_S = z["prox_surf"], z["dist_surf"]
PROX_N = np.loadtxt(FV / "prox_nodes.txt").astype(int).ravel(); DIST_N = np.loadtxt(FV / "dist_nodes.txt").astype(int).ravel()
REG = {"attach": np.isin(SURF_IDX, np.r_[PROX_S, DIST_S]), "belly": ~np.isin(SURF_IDX, np.r_[PROX_S, DIST_S])}
ys = V0F[:, 1]; Y_LEVELS = {f"h{int(f * 100)}": float(ys.min() + f * np.ptp(ys)) for f in (0.3, 0.5, 0.7)}


def defgrad(X):
    Dx = np.stack([X[ELEMS[:, i]] - X[ELEMS[:, 0]] for i in (1, 2, 3)], axis=2)
    return Dx @ DXI


def section_metrics(Pf):
    """CSA (cm^2) and thickness (mm; min caliper width of the section) at fixed femur-frame heights (y = femur long axis)."""
    tm = trimesh.Trimesh(Pf, TRIS, process=False); out = {}
    for k, y in Y_LEVELS.items():
        sec = tm.section(plane_origin=[0, y, 0], plane_normal=[0, 1, 0])
        if sec is None: out[k] = None; continue
        loops = [d[:, [0, 2]] for d in sec.discrete if len(d) > 3]          # femur-frame x,z (plane normal = y)
        area = float(sum(abs(0.5 * np.sum(L[:-1, 0] * L[1:, 1] - L[1:, 0] * L[:-1, 1])) for L in loops)) * 1e4
        pts = np.vstack(loops) if loops else None
        width = None
        if pts is not None and len(pts) > 3:
            from scipy.spatial import ConvexHull
            h = pts[ConvexHull(pts).vertices]; best = np.inf
            for i in range(len(h)):
                e = h[(i + 1) % len(h)] - h[i]; n = np.array([-e[1], e[0]]) / (np.linalg.norm(e) + 1e-12)
                best = min(best, np.ptp(h @ n))
            width = float(best * 1e3)
        out[k] = {"csa_cm2": area, "thickness_mm": width}
    return out


class Obstacles:
    def __init__(self):
        self.m = {"femur": trimesh.load(FV / "femur_ground.obj", process=False), "VI": trimesh.load(FV / "vi_ground.obj", process=False)}

    def sd(self, name, P): return trimesh.proximity.signed_distance(self.m[name], P)   # + inside

    def normals(self, name, P):
        _, _, tri = trimesh.proximity.closest_point(self.m[name], P); return self.m[name].face_normals[tri]


def load_run(d, tag):
    csv = np.genfromtxt(d / f"{tag}_frames.csv", delimiter=",", names=True)
    csv = np.atleast_1d(csv)
    X = np.fromfile(d / f"{tag}_nodes.f32", np.float32).reshape(-1, len(NODES), 3).astype(float)
    n = min(len(X), len(csv)); log = (d / f"{tag}_log.txt").read_text()
    return csv[:n], X[:n], log


def run_metrics(d, tag, obs, step=1, full=True):
    csv, X, log = load_run(d, tag)
    rows = []
    lam_all = []
    cum_slip = {"VI": np.zeros(len(S2F)), "femur": np.zeros(len(S2F))}; was_contact = {"VI": np.zeros(len(S2F), bool), "femur": np.zeros(len(S2F), bool)}
    prev = None
    frames = list(range(0, len(X), step)) or [0]
    for i in frames:
        Xi = X[i]; F = defgrad(Xi); J = np.linalg.det(F)
        vol = np.zeros(len(NODES)); np.add.at(vol, ELEMS.ravel(), np.repeat(J * V_REST / 4, 4)); Jn = vol / NODE_VOL0
        fd = np.einsum("mij,mj->mi", F, FIB); lam = np.linalg.norm(fd, axis=1); fdir = fd / lam[:, None]
        loa = Xi[DIST_N].mean(0) - Xi[PROX_N].mean(0); loa /= np.linalg.norm(loa)
        ang = np.degrees(np.arccos(np.clip(np.abs(fdir @ loa), 0, 1)))
        loa0 = NODES[DIST_N].mean(0) - NODES[PROX_N].mean(0); loa0 /= np.linalg.norm(loa0)
        ang0 = np.degrees(np.arccos(np.clip(np.abs(FIB @ loa0), 0, 1)))
        S = Xi[S2F]
        r = {"frame": int(i), "t_traj_s": float(csv["t_traj_s"][i]), "knee_deg": float(csv["knee_deg"][i]), "activation": float(csv["activation"][i]),
             "volume_rel": float(csv["volume_rel"][i]), "tendon_F_N": float(csv["tendon_F_N"][i]),
             "J_elem": {"min": float(J.min()), "p01": float(np.percentile(J, 1)), "p99": float(np.percentile(J, 99)), "max": float(J.max()),
                        "frac_abs_dev_gt_0.05": float((np.abs(J - 1) > 0.05).mean()), "frac_abs_dev_gt_0.2": float((np.abs(J - 1) > 0.2).mean()),
                        "volfrac_abs_dev_gt_0.05": float((V_REST * (np.abs(J - 1) > 0.05)).sum() / V_REST.sum()),
                        "volfrac_abs_dev_gt_0.2": float((V_REST * (np.abs(J - 1) > 0.2)).sum() / V_REST.sum()), "inverted": int((J <= 0).sum())},
             "J_nodal": {"min": float(Jn.min()), "max": float(Jn.max()), "frac_abs_dev_gt_0.05": float((np.abs(Jn - 1) > 0.05).mean())},
             "fibre_stretch": {"p05": float(np.percentile(lam, 5)), "median": float(np.median(lam)), "p95": float(np.percentile(lam, 95)),
                               "vol_mean": float((lam * V_REST).sum() / V_REST.sum())},
             "fibre_angle_to_line_of_action_deg": {"median": float(np.median(ang)), "p90": float(np.percentile(ang, 90)), "rest_median": float(np.median(ang0))},
             "prox_residual_mm": float(np.linalg.norm(Xi[PROX_N] - NODES[PROX_N], axis=1).max() * 1e3),
             "dist_rigid_residual_mm": rigid_res(NODES[DIST_N], Xi[DIST_N])["max_mm"]}
        if full:
            r["sections"] = section_metrics(to_femur(S))
            # logged prox_R = -sum(internal node forces) and tendon_F = k (x_plate - x_target): equilibrium of the free muscle
            # (quasi-static) reads prox_R + tendon_F + contact = 0 with these conventions (verified: |prox_R + tendon_F| -> 0 without contact)
            fb = np.array([csv[k][i] for k in ("prox_Rx", "prox_Ry", "prox_Rz")]) + np.array([csv[k][i] for k in ("tendon_Fx", "tendon_Fy", "tendon_Fz")])
            cf = np.array([csv[k][i] for k in ("contact_femur_Fx", "contact_femur_Fy", "contact_femur_Fz")]) + np.array([csv[k][i] for k in ("contact_obst_Fx", "contact_obst_Fy", "contact_obst_Fz")])
            ft = max(float(csv["tendon_F_N"][i]), 1e-9)
            r["force_balance"] = {"support_plus_spring_N": float(np.linalg.norm(fb)), "with_contact_plus_N": float(np.linalg.norm(fb + cf)),
                                  "with_contact_minus_N": float(np.linalg.norm(fb - cf)), "contact_N": float(np.linalg.norm(cf)), "tendon_N": ft,
                                  "n_contact": int(csv["n_contact_femur"][i] + csv["n_contact_obst"][i])}
            pen = {}
            for name in ("femur", "VI"):
                sd = obs.sd(name, S); pen[name] = {"max_mm": float(max(sd.max(), 0) * 1e3), "n_inside": int((sd > 0).sum())}
                contact = np.abs(sd) < 1e-3
                if prev is not None:
                    dsp = S - prev; nr = obs.normals(name, S)
                    tang = dsp - (dsp * nr).sum(1, keepdims=True) * nr
                    m = contact & was_contact[name]; cum_slip[name][m] += np.linalg.norm(tang[m], axis=1)
                was_contact[name] = contact
            r["penetration"] = pen
        rows.append(r); prev = S.copy(); lam_all.append(lam)
    status = "COMPLETED" if "COMPLETED" in log else "FAILED"
    fail = [l for l in log.splitlines() if l.startswith("lowJ")][:3]
    slip = {k: {"n_vertices_with_contact": int((v > 0).sum()), "median_mm": float(np.median(v[v > 0]) * 1e3) if (v > 0).any() else 0.0,
                "p95_mm": float(np.percentile(v[v > 0], 95) * 1e3) if (v > 0).any() else 0.0} for k, v in cum_slip.items()}
    return {"tag": tag, "status": status, "n_frames": int(len(X)), "first_lowJ": fail, "frames": rows, "slip_cumulative": slip,
            "header": [l for l in log.splitlines()[:4]]}, X, csv


def summarize(m):
    fr = m["frames"]
    if not fr: return {"tag": m["tag"], "status": m["status"]}
    g = lambda f: [f(r) for r in fr]
    out = {"tag": m["tag"], "status": m["status"], "n_frames": m["n_frames"],
           "J_elem_min": min(g(lambda r: r["J_elem"]["min"])), "J_elem_max": max(g(lambda r: r["J_elem"]["max"])),
           "J_nodal_min": min(g(lambda r: r["J_nodal"]["min"])), "J_nodal_max": max(g(lambda r: r["J_nodal"]["max"])),
           "volfrac_J_dev_gt_0.05_max": max(g(lambda r: r["J_elem"]["volfrac_abs_dev_gt_0.05"])),
           "volume_rel_absmax": max(g(lambda r: abs(r["volume_rel"]))), "inverted_max": max(g(lambda r: r["J_elem"]["inverted"])),
           "tendon_F_N_range": [min(g(lambda r: r["tendon_F_N"])), max(g(lambda r: r["tendon_F_N"]))],
           "fibre_stretch_median_range": [min(g(lambda r: r["fibre_stretch"]["median"])), max(g(lambda r: r["fibre_stretch"]["median"]))],
           "prox_residual_mm_max": max(g(lambda r: r["prox_residual_mm"])), "dist_rigid_residual_mm_max": max(g(lambda r: r["dist_rigid_residual_mm"])),
           "slip_cumulative": m["slip_cumulative"], "first_lowJ": m["first_lowJ"]}
    if "penetration" in fr[0]:
        out["penetration_max_mm"] = {k: max(r["penetration"][k]["max_mm"] for r in fr) for k in ("femur", "VI")}
        out["penetration_n_inside_max"] = {k: max(r["penetration"][k]["n_inside"] for r in fr) for k in ("femur", "VI")}
        out["force_balance_rel_max"] = max(min(r["force_balance"]["with_contact_plus_N"], r["force_balance"]["with_contact_minus_N"]) / max(r["force_balance"]["tendon_N"], 1) for r in fr)
        out["sections_first_last"] = [fr[0].get("sections"), fr[-1].get("sections")]
    return out


# ---------------------------------------------------------------- clips
def motion_bodies(action):
    key = "uci_seated_extension" if action.startswith("uci") else "opencap_squats"
    m = json.load(open(WEB / f"motion/{key}.json")); return m


def export_clip(spec, d, X, csv):
    """spec: {id, action, mode, tag, offset (motion index of trajectory t=0), label, provenance, pair}"""
    k = int(spec.get("frame_step", 1))
    if k > 1: X, csv = X[::k], csv[::k]                                     # subsample exact solver frames (no interpolation)
    m = motion_bodies(spec["action"]); T = np.array(m["time"]); dt = np.median(np.diff(T))
    tt = np.array(csv["t_traj_s"]); idx = np.clip(np.round(tt / dt).astype(int) + spec.get("offset", 0), 0, len(T) - 1)
    tmis = float(np.abs(T[idx] - T[spec.get("offset", 0)] - tt).max())
    S = np.stack([to_femur(x[S2F]) for x in X])                           # (n,1502,3) femur frame, m (absolute)
    D = S - V0F[None]; s = float(np.abs(D).max() / 32000 + 1e-12); q = np.round(D / s).astype(np.int16)
    err = float(np.abs(q * s - D).max())
    out_dir = WEB / "clips"; out_dir.mkdir(parents=True, exist_ok=True)
    q.tofile(out_dir / f"{spec['id']}_vl.bin")
    act = [round(float(a), 5) for a in csv["activation"]] if spec["mode"] == "active" else None
    clip = {"id": spec["id"], "action": spec["action"], "mode": spec["mode"], "kind": "fem", "pair": spec.get("pair"),
            "time": [round(float(x), 4) for x in tt], "knee_deg": [round(float(x), 3) for x in csv["knee_deg"]], "activation": act,
            "vl": {"bin": f"clips/{spec['id']}_vl.bin", "scale_m": s, "tolerance_m": s / 2, "n_frames": int(len(q)),
                   "encoding": "int16 displacement from V0_femur_frame (vl_surface.json); femur frame of the personalized model, m"},
            "bones": {b: [m["deltas"][b][j] for j in idx] for b in m["deltas"]}, "body_of_structure": m["body_of_structure"],
            "scalars": {"tendon_F_N": [round(float(x), 2) for x in csv["tendon_F_N"]], "volume_rel": [float(f"{x:.3e}") for x in csv["volume_rel"]],
                        "min_detF": [round(float(x), 4) for x in csv["min_detF"]]},
            "label": spec["label"], "provenance": spec["provenance"], "variant": spec.get("variant"), "run": spec["tag"],
            "numerics": spec.get("numerics"), "frame_step": k,
            "time_alignment_max_err_s": tmis, "roundtrip_max_err_m": err}
    json.dump(clip, open(out_dir / f"{spec['id']}.json", "w"))
    return {"id": spec["id"], "file": f"clips/{spec['id']}.json", "action": spec["action"], "mode": spec["mode"], "kind": "fem",
            "label": spec["label"], "provenance": spec["provenance"], "n_frames": int(len(q)), "bytes": int(q.nbytes),
            "roundtrip_max_err_mm": err * 1e3, "encoding_tolerance_mm": s / 2 * 1e3, "time_alignment_max_err_s": tmis}


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("matrix"); ap.add_argument("--clips"); ap.add_argument("--step", type=int, default=5)
    ap.add_argument("--compare"); a = ap.parse_args()
    d = W / "fem/vl_traj" / a.matrix; obs = Obstacles()
    idx = [l.split()[0:2] for l in open(d / "runs_index.txt") if l.strip()]
    out = {"matrix": a.matrix, "spec": (d / "spec.txt").read_text(), "git_commit": (d / "git_commit.txt").read_text().strip(),
           "runs_index": open(d / "runs_index.txt").read().splitlines(), "runs": {}, "y_levels_femur_frame_m": Y_LEVELS}
    cache = {}
    for tag, st in idx:
        if not (d / f"{tag}_frames.csv").exists() or (d / f"{tag}_frames.csv").stat().st_size < 400:
            out["runs"][tag] = {"tag": tag, "status": st, "n_frames": 0, "first_lowJ": [l for l in (d / f"{tag}_log.txt").read_text().splitlines() if l.startswith("lowJ")][:3]}
            continue
        m, X, csv = run_metrics(d, tag, obs, step=a.step); cache[tag] = (X, csv, m)
        out["runs"][tag] = summarize(m); out["runs"][tag]["status"] = st
        json.dump(m, open(d / f"{tag}_metrics.json", "w"))
        print(tag, st, {k: out["runs"][tag].get(k) for k in ("J_elem_min", "J_nodal_min", "inverted_max", "penetration_max_mm", "tendon_F_N_range")})
    if a.compare:   # pairs "tagA:tagB" — pose/time-matched comparisons after rigid alignment (all / attachment / belly)
        comp = []
        for pair in a.compare.split(","):
            ta, tb = pair.split(":")
            if ta not in cache or tb not in cache: comp.append({"pair": pair, "skipped": "missing run"}); continue
            XA, ca, _ = cache[ta]; XB, cb, _ = cache[tb]; n = min(len(XA), len(XB)); rr = []
            for i in range(0, n, max(1, n // 40)):
                SA, SB = to_femur(XA[i][S2F]), to_femur(XB[i][S2F])
                rr.append({"frame": i, "t": float(ca["t_traj_s"][i]), "knee_A": float(ca["knee_deg"][i]), "knee_B": float(cb["knee_deg"][i]),
                           "a_A": float(ca["activation"][i]), "a_B": float(cb["activation"][i]), **rigid_res(SA, SB, REG)})
            last = n - 1
            rr.append({"frame": last, "t": float(ca["t_traj_s"][last]), "knee_A": float(ca["knee_deg"][last]), "knee_B": float(cb["knee_deg"][last]),
                       "a_A": float(ca["activation"][last]), "a_B": float(cb["activation"][last]), **rigid_res(to_femur(XA[last][S2F]), to_femur(XB[last][S2F]), REG)})
            comp.append({"pair": pair, "frames": rr, "max_rms_mm": max(r["rms_mm"] for r in rr)})
        out["comparisons"] = comp
        # rigid control: every run vs the rigidly carried MRI rest surface (V0) after alignment
        out["vs_rigid_rest"] = {tag: rigid_res(V0F, to_femur(c[0][-1][S2F]), REG) for tag, c in cache.items()}
    # loading vs unloading: frames of the driven trajectory with matched knee angle and activation but opposite da/dt
    hyst = {}
    for tag, (X, csv, _) in cache.items():
        if "full" not in tag or "passive" in tag: continue
        kn, ac = np.array(csv["knee_deg"]), np.array(csv["activation"]); da = np.gradient(ac); pairs = []
        up, dn = np.where(da > 0.002)[0], np.where(da < -0.002)[0]
        for i in up[::3]:
            j = dn[np.argmin(np.abs(kn[dn] - kn[i]) / 1.0 + np.abs(ac[dn] - ac[i]) / 0.02)]
            if abs(kn[j] - kn[i]) < 1.0 and abs(ac[j] - ac[i]) < 0.02 and ac[i] > 0.1:
                pairs.append({"i": int(i), "j": int(j), "knee": float(kn[i]), "a": float(ac[i]), **rigid_res(to_femur(X[i][S2F]), to_femur(X[j][S2F]))})
        hyst[tag] = {"n_pairs": len(pairs), "rms_mm_median": float(np.median([p["rms_mm"] for p in pairs])) if pairs else None,
                     "rms_mm_max": float(max(p["rms_mm"] for p in pairs)) if pairs else None,
                     "definition": "pairs of frames with |dknee| < 1 deg, |da| < 0.02, a > 0.1, activation rising vs falling; shape difference after rigid alignment",
                     "pairs": pairs[:40]}
    out["loading_vs_unloading"] = hyst
    if a.clips:
        spec = json.load(open(a.clips)); clips = []
        for c in spec["clips"]:
            dd = W / "fem/vl_traj" / c["matrix"] if c.get("matrix") else d
            if c.get("matrix") and c["tag"] not in cache:
                lines = [l for l in open(dd / "runs_index.txt") if l.startswith(c["tag"] + " ")]
                if lines and " COMPLETED " in lines[-1]:
                    m_, X_, csv_ = run_metrics(dd, c["tag"], obs, step=a.step); cache[c["tag"]] = (X_, csv_, m_)
                    out["runs"][c["tag"]] = {**summarize(m_), "status": "COMPLETED", "matrix": c["matrix"]}
            st_ = out["runs"].get(c["tag"], {}).get("status")
            if c["tag"] not in cache or st_ != "COMPLETED":                # never export partial frames of a failed run
                print("clip skipped (run missing or not COMPLETED):", c["id"], st_); continue
            X, csv, _ = cache[c["tag"]]; clips.append({**export_clip(c, dd, X, csv), "matrix": c.get("matrix", a.matrix)})
        json.dump({"default": spec["default"], "clips": clips}, open(WEB / "clips/index.json", "w"), indent=1)
        out["clips"] = clips
    txt = json.dumps(out, indent=1).replace(str(W), "$MIMDT_WORK")        # no private absolute paths in published results
    open(RES / f"fem_traj_{a.matrix}.json", "w").write(txt)


if __name__ == "__main__":
    main()
