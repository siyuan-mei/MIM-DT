"""E16 — Audit of the deformation export chain (solver output -> exporter -> web assets).

Recomputes from the CURRENT assets (no numbers copied from earlier reports):
  * mesh identity: web VL surface (vl_surface.json) vs FEM surface (surface_tris.txt / surface_to_fem.txt / nodes.txt),
    vertex ordering, units (m), frame (femur frame of the personalized model at the MRI pose);
  * semantics: fem_states.bin = ABSOLUTE femur-frame positions (m); geometric_*.bin = int16 DISPLACEMENTS from V0;
  * pose x activation coverage of the exported FEM states vs the UCI trajectory (knee angle, VM-proxy activation);
  * rigid-alignment residual between states (proper rotation, det +1, no scale), surface volume change.
Writes results/deformation/audit_export.json. Read-only with respect to all inputs.
"""
import json, os, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
W = Path(os.environ["MIMDT_WORK"])
WEB = ROOT / "web/public/demo-data"
OUT = ROOT / "results/deformation/audit_export.json"


def kabsch(A, B):
    """Best proper rigid transform (R, t) minimising |R A + t - B| (rows = corresponding points); det R = +1, no scale."""
    ca, cb = A.mean(0), B.mean(0)
    H = (A - ca).T @ (B - cb)
    U, S, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, d]) @ U.T
    return R, cb - R @ ca


def rigid_residual(A, B):
    R, t = kabsch(A, B)
    r = np.linalg.norm(A @ R.T + t - B, axis=1)
    return {"rms_mm": float(np.sqrt((r ** 2).mean()) * 1e3), "p95_mm": float(np.percentile(r, 95) * 1e3), "max_mm": float(r.max() * 1e3),
            "rotation_deg": float(np.degrees(np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1)))), "translation_mm": float(np.linalg.norm(t) * 1e3),
            "det_R": float(np.linalg.det(R))}


def surf_volume(V, F):
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6)


def main():
    rep = {"inputs": {}}
    surf = json.load(open(WEB / "deformation/vl_surface.json"))
    lab = json.load(open(WEB / "deformation/deform_lab.json"))
    V0 = np.array(surf["V0_femur_frame"]); F = np.array(surf["F"]); Tf = np.vstack([np.array(surf["femur_ref_pose"]), [0, 0, 0, 1]])
    nV = len(V0)
    # --- mesh identity vs FEM inputs ------------------------------------------------------------------------------
    d = W / "fem/vl"
    nodes = np.loadtxt(d / "nodes.txt"); s2f = np.loadtxt(d / "surface_to_fem.txt").astype(int).ravel()
    tris = np.loadtxt(d / "surface_tris.txt").astype(int)
    Xg = nodes[s2f]                                      # ground frame (m), MRI pose
    Tfi = np.linalg.inv(Tf); Xf = Xg @ Tfi[:3, :3].T + Tfi[:3, 3]
    rep["mesh_identity"] = {"n_surface_vertices_web": nV, "n_surface_vertices_fem": int(len(s2f)), "n_tris_web": int(len(F)),
                            "tris_identical": bool(len(tris) == len(F) and np.array_equal(tris, F)),
                            "max_vertex_mismatch_mm": float(np.abs(Xf - V0).max() * 1e3),
                            "note": "web V0 = FEM rest nodes[surface_to_fem] mapped ground->femur frame with femur_ref_pose^-1"}
    # --- FEM states: absolute positions --------------------------------------------------------------------------
    st = lab["fem"]["states"]
    P = np.fromfile(WEB / "deformation/fem_states.bin", np.float32).reshape(len(st), nV, 3).astype(float)
    key = {(s["knee_deg"], s["activation"]): s["index"] for s in st}
    i00 = key[(0.0, 0.0)]
    rep["fem_states"] = {"n_states": len(st), "shape": list(P.shape), "units": "m", "semantics": "absolute positions, femur frame",
                         "rest_vs_a0_k0_max_mm": float(np.abs(P[i00] - V0).max() * 1e3),
                         "grid": sorted([[s["knee_deg"], s["activation"]] for s in st])}
    # coverage table: activations available per knee angle
    cov = {}
    for s in st: cov.setdefault(s["knee_deg"], []).append(s["activation"])
    rep["fem_states"]["activations_per_knee_deg"] = {str(k): sorted(v) for k, v in sorted(cov.items())}
    # --- rigid residual a=0 vs a=0.75 at 0 deg, plus volume ---------------------------------------------------------
    i75 = key[(0.0, 0.75)]
    rr = rigid_residual(P[i00], P[i75])
    v0, v75 = surf_volume(P[i00], F), surf_volume(P[i75], F)
    m75 = next(s["metrics"] for s in st if s["index"] == i75)
    rep["active_vs_passive_k0"] = {**rr, "surface_volume_change_rel": v75 / v0 - 1, "reported_volume_change_rel": m75["volume_change_rel"],
                                   "reported_min_detF": m75["min_detF"], "reported_max_detF": m75["max_detF"],
                                   "reported_inverted": m75["inverted_elements"]}
    # --- Model A (geometric) semantics --------------------------------------------------------------------------
    gk = lab["geometric"]
    q = np.fromfile(WEB / gk["bin"], np.int16).reshape(len(gk["knee_deg"]), nV, 3)
    rep["geometric_knee"] = {"semantics": "int16 displacement from V0 (femur frame), decode = q*scale (m)", "scale_m": gk["scale"],
                             "max_abs_disp_mm": float(np.abs(q).max() * gk["scale"] * 1e3), "encoding_tolerance_mm": gk["scale"] * 0.5e3}
    # --- trajectory coverage: UCI ----------------------------------------------------------------------------------
    m = json.load(open(WEB / "motion/uci_seated_extension.json")); e = json.load(open(WEB / "signals/emg_uci_n1_seated.json"))
    kn = np.array(m["q"]["knee_angle_r"]); a = np.array(e["channels"]["VM"]["activation_50hz"])
    n = min(len(kn), len(a)); kn, a = kn[:n], a[:n]
    max_a_at = lambda k: max(cov.get(float(round(k / 10) * 10), [0.0]))
    unsupported = int(sum(1 for k, x in zip(kn, a) if x > max_a_at(k) + 1e-9))
    rep["uci_coverage"] = {"n_samples": int(n), "knee_range_deg": [float(kn.min()), float(kn.max())], "activation_range": [float(a.min()), float(a.max())],
                           "samples_above_0.2": int((a > 0.2).sum()), "samples_outside_exported_grid": unsupported,
                           "conclusion": "rectangular (knee x activation) interpolation over the trial is NOT supported by the exported grid"}
    # --- attachment patch extent ------------------------------------------------------------------------------------
    prox = np.loadtxt(d / "prox_nodes.txt").astype(int).ravel(); dist = np.loadtxt(d / "dist_nodes.txt").astype(int).ravel()
    sset = set(s2f.tolist())
    rep["attachments"] = {"n_nodes": int(len(nodes)), "prox_fixed_nodes": int(len(prox)), "dist_plate_nodes": int(len(dist)),
                          "prox_surface_fraction": len(sset & set(prox.tolist())) / len(s2f),
                          "dist_surface_fraction": len(sset & set(dist.tolist())) / len(s2f)}
    # --- penetration of the exported V1 FEM states into femur / VI (signed distance, + inside; obstacle meshes from 08c/08f)
    try:
        import trimesh
        obs = {"femur": trimesh.load(d / "femur_ground.obj", process=False), "VI": trimesh.load(d / "vi_ground.obj", process=False)}
        pen = []
        for st_ in st:
            Pg = P[st_["index"]] @ Tf[:3, :3].T + Tf[:3, 3]          # femur frame -> simulation (ground, MRI pose) frame
            row = {"knee_deg": st_["knee_deg"], "activation": st_["activation"]}
            for k, m in obs.items():
                sd = trimesh.proximity.signed_distance(m, Pg); row[f"{k}_max_mm"] = float(max(sd.max(), 0) * 1e3); row[f"{k}_n_inside"] = int((sd > 0).sum())
            pen.append(row)
        rep["v1_states_penetration"] = {"rows": pen, "VI_max_mm": max(r["VI_max_mm"] for r in pen), "femur_max_mm": max(r["femur_max_mm"] for r in pen),
                                        "note": "VI obstacle = vi_ground.obj (VI surface de-overlapped from the VL rest surface by <= 1.05 mm)"}
    except Exception as ex:
        rep["v1_states_penetration"] = {"error": str(ex)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    json.dump(rep, open(OUT, "w"), indent=1)
    print(json.dumps(rep, indent=1)[:4000])


if __name__ == "__main__":
    main()
