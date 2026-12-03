"""E23-E25 — Analysis of the FEM failure-investigation matrices ($MIMDT_WORK/fem/diag_v4/<matrix>/).

V1 matrices (VLFemDiag; per-step monitor <tag>_steps.csv, hold state <tag>_hold.txt):
  per run: status, parent, worst per-step J with element and time, first inversion (t, excitation, elements), max #inverted,
  max rest-volume fraction with J < 0.2, |dV/V0| max, hold-state tendon force / proximal reaction; comparisons of hold-state surfaces
  (identical surface vertices across meshes -> direct RMS on the common mapped surface) for reproducibility, time step and mesh.
M3 matrix (VLFemTrajDiag; <tag>_frames.csv, <tag>_nodes.f32, <tag>_log.txt):
  per run: status, integrator worst J (log), per-frame element J (all recorded frames): min, #inverted, bad volume fraction (J < 0.2),
  volume, tendon force range, contact forces, signed penetration into femur / VI (every `pen_step`-th frame) and two sliding measures:
  'near-surface path' (cumulative tangential displacement of vertices within 1 mm of the obstacle) and 'force-bearing slip' (only while
  the vertex is inside the compliant contact layer, i.e. carries contact force f = depth / compliance); comparisons with the parent.
Usage (img container): python scripts/21_fem_diag_analysis.py [--pen-step 2]   -> results/fem_diag/diag_summary.json
"""
import argparse, json, os, re
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"]); DG = W / "fem/diag_v4"
V1RUNS = W / "fem/vl_runs/main"; TRAJ = W / "fem/vl_traj"


def index(mx):
    rows = {}
    p = DG / mx / "runs_index.txt"
    if not p.exists(): return rows
    for l in p.read_text().splitlines():
        if not l.strip(): continue
        f = l.split(); d = {"status": f[1]}
        for k in ("parent", "class", "wall_s"):
            m = re.search(rf"{k}=(\S+)", l); d[k] = m.group(1) if m else None
        m = re.search(r"args=\[(.*?)\]", l); d["args"] = " ".join(m.group(1).split()) if m else ""
        m = re.search(r"(Warning: .*|maspack\S* .*)$", l); d["solver_message"] = m.group(1)[:200] if m else None
        rows[f[0]] = d
    return rows


def mesh_dir(args):
    m = re.search(r"-dir (\S+)", args); return Path(m.group(1)) if m else W / "fem/vl"


def read_hold(p):
    if not p.exists(): return None
    L = p.read_text().splitlines(); i = L.index("surface"); kv = {}
    for l in L[:i]:
        f = l.split(); kv[f[0]] = [float(x) if re.match(r"^-?[\d.]+([eE][-+]?\d+)?$", x) else x for x in f[1:]]
    S = np.array([[float(x) for x in l.split()] for l in L[i + 1:] if l.strip()])
    return {"tendon_F_N": float(np.linalg.norm(kv["tendon_force_N"])), "prox_R_N": float(np.linalg.norm(kv["reaction_prox_N"])),
            "volume_change_rel": kv["volume_change_rel"][0], "min_detF": kv["min_detF"][0], "inverted": int(kv["inverted_elements"][0]),
            "max_node_disp_mm": kv["max_node_disp_m"][0] * 1e3, "surface": S}


def v1_run(mx, tag, meta):
    d = DG / mx; out = {"matrix": mx, "tag": tag, **meta, "mesh": mesh_dir(meta["args"]).name}
    st = d / f"{tag}_steps.csv"
    if st.exists() and st.stat().st_size > 100:
        c = np.atleast_1d(np.genfromtxt(st, delimiter=",", names=True))
        ok = np.isfinite(c["min_J"]); i = int(np.nanargmin(c["min_J"]))
        out.update({"n_steps": int(len(c)), "t_last": float(c["t_s"][-1]), "worst_J": float(c["min_J"][i]), "worst_J_elem": int(c["elem_min_J"][i]),
                    "worst_J_t": float(c["t_s"][i]), "worst_J_excitation": float(c["excitation"][i]), "max_inverted": int(c["n_J_le0"].max()),
                    "volume_rel_absmax": float(np.abs(c["volume_rel"]).max()), "all_finite": bool(ok.all())})
        if "bad_volfrac_J_lt_02" in c.dtype.names: out["bad_volfrac_J_lt_0.2_max"] = float(c["bad_volfrac_J_lt_02"].max())
        pos = c["min_J"] > 0
        if (~pos).any():
            k = int(np.argmax(~pos)); out["first_inversion"] = {"t": float(c["t_s"][k]), "excitation": float(c["excitation"][k])}
            if k > 0: out["first_inversion"]["J_step_before"] = float(c["min_J"][k - 1])
        jumps = np.abs(np.diff(c["min_J"])); out["largest_step_dJ"] = float(jumps.max()) if len(jumps) else 0.0
    inv = d / f"{tag}_inverted.txt"
    if inv.exists():
        L = inv.read_text().splitlines(); out["inverted_at_first"] = [int(l.split()[0]) for l in L[1:]][:200]
    h = read_hold(d / f"{tag}_hold.txt")
    if h: out["hold"] = {k: v for k, v in h.items() if k != "surface"}
    return out, (h["surface"] if h else None)


def rms(A, B): d = np.linalg.norm(A - B, axis=1) * 1e3; return {"rms_mm": float(np.sqrt((d ** 2).mean())), "max_mm": float(d.max())}


def v1_section():
    runs, surf = {}, {}
    for mx in ("diag_v1_repro", "diag_v1_variants", "diag_v1_conv", "diag_v1_thr16", "diag_mesh_h3"):
        for tag, meta in index(mx).items():
            r, S = v1_run(mx, tag, meta); runs[tag] = r
            if S is not None: surf[tag] = (S, r["hold"])
    for t in ("act_a0.2", "act_a0.75", "mesh_h4_a0.2"):                    # original V1 states (read-only)
        h = read_hold(V1RUNS / f"{t}_hold.txt")
        if h: surf["orig:" + t] = (h["surface"], {k: v for k, v in h.items() if k != "surface"})
    comps = [("reproducibility", "orig:act_a0.2", "R_mesh_h6_a0.2"), ("reproducibility", "orig:act_a0.75", "R_act_a0.75"),
             ("reproducibility", "orig:mesh_h4_a0.2", "R_mesh_h4_a0.2"),
             ("time_step_a1.0", "C_a1.0_dt0.25ms", "V_a1.0_dt0.5ms"), ("time_step_a0.75", "C_a0.75_dt0.5ms", "R_act_a0.75"),
             ("mesh_a1.0_dt0.5ms_h6_vs_h4", "C_h4_a1.0_dt0.5ms", "V_a1.0_dt0.5ms"),
             ("mesh_a0.2_dt2ms_h6_vs_h4", "R_mesh_h4_a0.2", "R_mesh_h6_a0.2"),
             ("mesh_a0.2_dt0.5ms_h6_vs_h4", "C_h4_a0.2_dt0.5ms", "C_h6_a0.2_dt0.5ms"),
             ("mesh_a0.2_dt0.5ms_h10_vs_h4", "C_h4_a0.2_dt0.5ms", "C_h10_a0.2_dt0.5ms"),
             ("time_step_h6_a0.2", "C_h6_a0.2_dt0.5ms", "R_mesh_h6_a0.2"),
             ("mesh_a0.2_h4_vs_h3", "C_h3_a0.2", "R_mesh_h4_a0.2"), ("mesh_a0.2_h6_vs_h3", "C_h3_a0.2", "R_mesh_h6_a0.2"),
             ("mesh_a1.0_h4_vs_h3", "C_h3_a1.0_dt0.5ms", "C_h4_a1.0_dt0.5ms"), ("mesh_a1.0_h6_vs_h3", "C_h3_a1.0_dt0.5ms", "V_a1.0_dt0.5ms"),
             ("sensitivity_c10_5k_vs_500_a1.0", "V_a1.0_dt0.5ms", "V_a1.0_c5k"),
             ("formulation_NODAL_vs_ELEMENT_h10_a0.2", "C_h10_a0.2_dt0.5ms", "V_h10_a0.2_incompNODAL")]
    out = []
    for kind, ref, x in comps:
        if ref in surf and x in surf:
            (A, ha), (B, hb) = surf[ref], surf[x]
            out.append({"kind": kind, "reference": ref, "run": x, **rms(B, A),
                        "tendon_F_N": [hb["tendon_F_N"], ha["tendon_F_N"]], "tendon_rel_diff": abs(hb["tendon_F_N"] - ha["tendon_F_N"]) / max(ha["tendon_F_N"], 1e-9),
                        "prox_R_N": [hb["prox_R_N"], ha["prox_R_N"]], "prox_rel_diff": abs(hb["prox_R_N"] - ha["prox_R_N"]) / max(ha["prox_R_N"], 1e-9)})
        else:
            out.append({"kind": kind, "reference": ref, "run": x, "skipped": "missing hold state"})
    return runs, out


# ------------------------------------------------------------------------------------------------ M3 trajectories
class Mesh:
    def __init__(self, d):
        self.d = d; self.V0 = np.loadtxt(d / "nodes.txt"); self.T = np.loadtxt(d / "elems.txt").astype(int)
        self.s2f = np.loadtxt(d / "surface_to_fem.txt").astype(int).ravel()
        DX = np.stack([self.V0[self.T[:, i]] - self.V0[self.T[:, 0]] for i in (1, 2, 3)], axis=2)
        self.DXI = np.linalg.inv(DX); self.vrest = np.abs(np.linalg.det(DX)) / 6

    def J(self, X):
        Dx = np.stack([X[self.T[:, i]] - X[self.T[:, 0]] for i in (1, 2, 3)], axis=2); return np.linalg.det(Dx @ self.DXI)


def m3_load(d, tag, mesh):
    csv = np.atleast_1d(np.genfromtxt(d / f"{tag}_frames.csv", delimiter=",", names=True))
    X = np.fromfile(d / f"{tag}_nodes.f32", np.float32).reshape(-1, len(mesh.V0), 3).astype(float)
    n = min(len(X), len(csv)); return csv[:n], X[:n], (d / f"{tag}_log.txt").read_text()


def m3_run(d, tag, meta, obs, pen_step, compliance):
    mesh = Mesh(mesh_dir(meta["args"]) if meta.get("args") else W / "fem/vl"); csv, X, log = m3_load(d, tag, mesh)
    m = re.search(r"COMPLETED t=([\d.]+) frames=(\d+) worstMinJ=([\d.eE+-]+) elem=(\d+) at t=([\d.]+)", log)
    low = [l for l in log.splitlines() if l.startswith("lowJ")]
    Js = np.array([mesh.J(x) for x in X]); bad = (Js < 0.2) @ mesh.vrest / mesh.vrest.sum()
    F = csv["tendon_F_N"]; nrm = lambda a, b, c: np.sqrt(csv[a] ** 2 + csv[b] ** 2 + csv[c] ** 2)
    r = {"tag": tag, **meta, "mesh": mesh.d.name, "n_frames": int(len(X)), "all_finite": bool(np.isfinite(X).all()),
         "integrator": ({"worst_J": float(m.group(3)), "elem": int(m.group(4)), "t_sim": float(m.group(5))} if m else None),
         "n_steps_J_lt_0.15": len(low), "lowJ_first": low[:1], "lowJ_min_line": (min(low, key=lambda l: float(re.search(r"minJ=([\d.eE+-]+)", l).group(1))) if low else None),
         "frames_J_min": float(Js.min()), "frames_J_min_elem": int(np.unravel_index(Js.argmin(), Js.shape)[1]),
         "frames_J_min_t": float(csv["t_traj_s"][np.unravel_index(Js.argmin(), Js.shape)[0]]),
         "frames_inverted_max": int((Js <= 0).sum(1).max()), "bad_volfrac_J_lt_0.2_max": float(bad.max()),
         "bad_volfrac_J_lt_0.2_frames_gt0": int((bad > 0).sum()), "volume_rel_absmax": float(np.abs(csv["volume_rel"]).max()),
         "tendon_F_N_range_all_frames": [float(F.min()), float(F.max())],
         "contact_femur_N_max": float(nrm("contact_femur_Fx", "contact_femur_Fy", "contact_femur_Fz").max()),
         "contact_obst_N_max": float(nrm("contact_obst_Fx", "contact_obst_Fy", "contact_obst_Fz").max())}
    if obs is not None:
        pen = {k: [] for k in obs}; path = {k: np.zeros(len(mesh.s2f)) for k in obs}; fslip = {k: np.zeros(len(mesh.s2f)) for k in obs}
        prev = None; prev_sd = {}
        for i in range(0, len(X), pen_step):
            S = X[i][mesh.s2f]
            for k, o in obs.items():
                sd = o.sd(S); pen[k].append(float(max(sd.max(), 0) * 1e3))
                if prev is not None:
                    nr = o.normals(S); dsp = S - prev; tang = np.linalg.norm(dsp - (dsp * nr).sum(1, keepdims=True) * nr, axis=1)
                    near = (np.abs(sd) < 1e-3) & (np.abs(prev_sd[k]) < 1e-3); load = (sd > 0) & (prev_sd[k] > 0)
                    path[k][near] += tang[near]; fslip[k][load] += tang[load]
                prev_sd[k] = sd
            prev = S
        r["penetration_max_mm"] = {k: max(v) for k, v in pen.items()}
        r["penetration_t_of_max"] = {k: float(csv["t_traj_s"][int(np.argmax(v)) * pen_step]) for k, v in pen.items()}
        r["sliding"] = {k: {"near_surface_path_mm_median": float(np.median(path[k][path[k] > 0]) * 1e3) if (path[k] > 0).any() else 0.0,
                            "near_surface_path_n_vertices": int((path[k] > 0).sum()),
                            "force_bearing_slip_mm_median": float(np.median(fslip[k][fslip[k] > 0]) * 1e3) if (fslip[k] > 0).any() else 0.0,
                            "force_bearing_slip_mm_p95": float(np.percentile(fslip[k][fslip[k] > 0], 95) * 1e3) if (fslip[k] > 0).any() else 0.0,
                            "force_bearing_n_vertices": int((fslip[k] > 0).sum())} for k in obs}
        r["pen_step"] = pen_step
    return r, mesh, X, csv


class Obstacle:
    def __init__(self, path):
        import trimesh
        self.tm = trimesh; self.m = trimesh.load(path, process=False)
    def sd(self, P): return self.tm.proximity.signed_distance(self.m, P)            # + inside
    def normals(self, P): _, _, tri = self.tm.proximity.closest_point(self.m, P); return self.m.face_normals[tri]


def m3_section(pen_step, only=None):
    obs = {"femur": Obstacle(W / "fem/vl/femur_ground.obj"), "VI": Obstacle(W / "fem/vl/vi_ground.obj")}
    parents = {"M3_uci_full": TRAJ / "traj_m3", "M3_uci_full_passive": TRAJ / "traj_m3", "M3_opencap_passive_dt1ms": TRAJ / "traj_m3_retry",
               "M3_st_k25_a0.0": TRAJ / "traj_m3"}
    runs, cache = {}, {}
    for tag, d in parents.items():
        if (d / f"{tag}_frames.csv").exists():
            r, mesh, X, csv = m3_run(d, tag, {"status": "COMPLETED", "parent": None, "args": ""}, None if only else obs, pen_step, 1e-5)
            runs[tag] = r; cache[tag] = (mesh, X, csv)
    for mx, tag, meta in [(mx, t, m) for mx in ("diag_m3", "diag_full_pair_h4", "diag_h3_traj") for t, m in index(mx).items()]:
        d = DG / mx
        if tag.startswith("G_cycle"): continue                    # cycle-pair runs are evaluated in scripts/21_fem_promotion_gate.py
        if only and tag not in only: continue
        if meta["status"] != "COMPLETED" or not (d / f"{tag}_frames.csv").exists():
            runs[tag] = {"tag": tag, **meta}; continue
        r, mesh, X, csv = m3_run(d, tag, meta, obs, pen_step, None); runs[tag] = r; cache[tag] = (mesh, X, csv)
    comps = []
    for tag, r in runs.items():
        p = r.get("parent")
        if not p or p not in cache or tag not in cache: continue
        (mA, XA, cA), (mB, XB, cB) = cache[p], cache[tag]; n = min(len(XA), len(XB))
        d = np.linalg.norm(XA[:n][:, mA.s2f] - XB[:n][:, mB.s2f], axis=2) * 1e3; rr = np.sqrt((d ** 2).mean(1))
        fa, fb = cA["tendon_F_N"][:n], cB["tendon_F_N"][:n]
        comps.append({"run": tag, "parent": p, "frames": int(n), "surface_rms_mm_max": float(rr.max()), "surface_rms_mm_median": float(np.median(rr)),
                      "surface_rms_mm_t_of_max": float(cA["t_traj_s"][int(rr.argmax())]), "surface_max_mm": float(d.max()),
                      "tendon_rel_diff_max": float(np.max(np.abs(fa - fb) / np.maximum(np.abs(fa), 1.0))),
                      "time_match_max_s": float(np.abs(cA["t_traj_s"][:n] - cB["t_traj_s"][:n]).max())})
    return runs, comps


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--pen-step", type=int, default=2); ap.add_argument("--skip-m3", action="store_true")
    ap.add_argument("--only", nargs="*", help="(re)analyse only these M3 diag tags and merge into the existing summary (parents without penetration)")
    a = ap.parse_args()
    v1_runs, v1_comp = v1_section()
    out = ROOT / "results/fem_diag/diag_summary.json"
    old = json.loads(out.read_text()) if out.exists() else {}
    res = {"v1_runs": v1_runs, "v1_comparisons": v1_comp}
    if a.skip_m3:
        for k in ("m3_runs", "m3_comparisons"):
            if k in old: res[k] = old[k]
    else:
        m3_runs, m3_comp = m3_section(a.pen_step, a.only)
        if a.only:
            keep = {k: v for k, v in old.get("m3_runs", {}).items()}; keep.update({k: v for k, v in m3_runs.items() if k in a.only})
            comps = [c for c in old.get("m3_comparisons", []) if c["run"] not in a.only] + [c for c in m3_comp if c["run"] in a.only]
            m3_runs, m3_comp = keep, comps
        res["m3_runs"] = m3_runs; res["m3_comparisons"] = m3_comp
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res, indent=1, default=float).replace(str(W), "$MIMDT_WORK"))
    for t, r in v1_runs.items():
        print(t, r.get("status"), r.get("parent"), "worstJ %.4g e%s t%.3f" % (r.get("worst_J", np.nan), r.get("worst_J_elem"), r.get("worst_J_t", np.nan)),
              "inv", r.get("max_inverted"), "bad", r.get("bad_volfrac_J_lt_0.2_max"), "first_inv", r.get("first_inversion"), "F", (r.get("hold") or {}).get("tendon_F_N"))
    for c in v1_comp: print(c)
    for t, r in res.get("m3_runs", {}).items():
        print(t, r.get("status"), r.get("integrator"), "framesJ", r.get("frames_J_min"), r.get("frames_J_min_elem"), "bad", r.get("bad_volfrac_J_lt_0.2_max"),
              "pen", r.get("penetration_max_mm"), "F", r.get("tendon_F_N_range_all_frames"), "C", r.get("contact_obst_N_max"))
    for c in res.get("m3_comparisons", []): print(c)
