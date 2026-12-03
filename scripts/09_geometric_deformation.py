"""P7 — Model A: attachment-aware geometric deformation of the vastus lateralis (skeleton-driven only).

All computations in the femur frame (proximal attachment static). For each frame t:
  A(t)   = line-of-action-driven distal motion: follows the VL insertion point (OpenSim vaslat_r-P3, fixed
           in the patella) and rotates only to keep the muscle line of action aligned (src/mimdt/boundary.py)
  LBS    : v' = (1-w) v + w A(t) v,  w = smoothstep(u), u = Laplace field (0 proximal, 1 distal attachment)
  Volume : radial offsets from the line of action (proximal centroid -> transformed distal centroid) are
           scaled by (1 + α g(u)), g(u) = 4u(1-u) (vanishes at both attachments); α is found by bisection
           such that the enclosed volume equals the rest volume (incompressibility as a global constraint).
The model does NOT respond to activation (no phenomenological bulging is added).
Metrics: volume error, attachment residuals, smoothness, inverted triangles, penetration into the femur,
runtime. Outputs: results/deformation/geometric_*.json and web/public/demo-data/deformation/*.bin.
"""
import json, os, time
from pathlib import Path
import numpy as np
import vtk
from vtk.util import numpy_support as ns

from mimdt import ROOT
from mimdt import meshing as M
from mimdt.boundary import line_of_action_transform, insertion_in_patella

WF = Path(os.environ["MIMDT_WORK"]) / "fem" / "vl"
MOT = ROOT / "results" / "motion"
OUT = ROOT / "results" / "deformation"
WEB = ROOT / "web" / "public" / "demo-data" / "deformation"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)


def T34(a):
    T = np.eye(4); T[:3, :] = np.asarray(a, float).reshape(3, 4); return T


def tri_volume(V, F):
    return float(np.einsum("ij,ij->i", V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])).sum() / 6.0)


def normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)


class GeometricVL:
    def __init__(self, sim, femur_local_poly):
        self.V0 = sim["V_fem"]; self.F = sim["F"]
        u = np.clip(sim["u"], 0, 1)
        self.u = u; self.w = u * u * (3 - 2 * u)
        self.g = 4 * u * (1 - u)
        self.prox, self.dist = sim["prox"], sim["dist"]
        self.cp = self.V0[self.prox].mean(0); self.cd = self.V0[self.dist].mean(0)
        self.L0 = np.linalg.norm(self.cd - self.cp)
        self.vol0 = tri_volume(self.V0, self.F)
        self.n0 = normals(self.V0, self.F)
        # adjacency for a uniform Laplacian (smoothness metric)
        E = np.vstack([self.F[:, [0, 1]], self.F[:, [1, 2]], self.F[:, [2, 0]]]); E = np.unique(np.sort(E, 1), axis=0)
        n = len(self.V0); import scipy.sparse as sp
        A = sp.coo_matrix((np.ones(2 * len(E)), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(n, n)).tocsr()
        deg = np.asarray(A.sum(1)).ravel(); self.Lap = sp.diags(1 / deg) @ A - sp.eye(n)
        self.femur = femur_local_poly

    def deform(self, A):
        V0, w = self.V0, self.w[:, None]
        VA = V0 @ A[:3, :3].T + A[:3, 3]
        V1 = (1 - w) * V0 + w * VA
        cd_t = A[:3, :3] @ self.cd + A[:3, 3]
        axis = cd_t - self.cp; L = np.linalg.norm(axis); e = axis / L
        c = self.cp + np.outer(self.u, axis)                       # point on the line of action
        r = V1 - c; r_perp = r - np.outer(r @ e, e)
        def vol_for(alpha):
            return tri_volume(V1 + (alpha * self.g)[:, None] * r_perp, self.F)
        lo, hi = -0.6, 0.6
        f_lo, f_hi = vol_for(lo) - self.vol0, vol_for(hi) - self.vol0
        alpha = 0.0
        if f_lo * f_hi < 0:
            for _ in range(50):
                mid = 0.5 * (lo + hi); fm = vol_for(mid) - self.vol0
                if f_lo * fm <= 0: hi = mid
                else: lo, f_lo = mid, fm
            alpha = 0.5 * (lo + hi)
        V2 = V1 + (alpha * self.g)[:, None] * r_perp
        return V2, {"stretch": L / self.L0, "alpha": alpha, "V_lbs": V1}

    def metrics(self, V, A, V_lbs):
        d = V - self.V0
        tgt_dist = self.V0[self.dist] @ A[:3, :3].T + A[:3, 3]
        n1 = normals(V, self.F)
        # rotation-compensated normal flip test: compare with the LBS-only normals
        n_ref = normals(V_lbs, self.F)
        lap = self.Lap @ d
        pts = vtk.vtkPoints(); pts.SetData(ns.numpy_to_vtk(V, deep=True)); pd = vtk.vtkPolyData(); pd.SetPoints(pts)
        sel = vtk.vtkSelectEnclosedPoints(); sel.SetInputData(pd); sel.SetSurfaceData(self.femur); sel.Update()
        inside = ns.vtk_to_numpy(sel.GetOutput().GetPointData().GetArray("SelectedPoints"))
        return {"volume_rel_err": tri_volume(V, self.F) / self.vol0 - 1, "volume_rel_err_lbs_only": tri_volume(V_lbs, self.F) / self.vol0 - 1,
                "prox_attach_residual_mm": float(np.linalg.norm(d[self.prox], axis=1).max() * 1000),
                "dist_attach_residual_mm": float(np.linalg.norm(V[self.dist] - tgt_dist, axis=1).max() * 1000),
                "max_disp_mm": float(np.linalg.norm(d, axis=1).max() * 1000),
                "smoothness_lap_over_disp": float(np.linalg.norm(lap, axis=1).mean() / max(np.linalg.norm(d, axis=1).mean(), 1e-12)),
                "flipped_tris_vs_lbs": int((np.einsum("ij,ij->i", n1, n_ref) < 0).sum()),
                "frac_vertices_inside_femur": float(inside.mean())}


def load_sim(sweep):
    z = np.load(WF / "vl_sim.npz")
    Tf_ref = T34(sweep["reference_pose_bodies"]["femur_r"])
    Tfi = np.linalg.inv(Tf_ref)
    Vg = z["surf_V_g"]
    V_fem = Vg @ Tfi[:3, :3].T + Tfi[:3, 3]
    u_surf = z["laplace_u"][z["surf2fem"]]
    return {"V_fem": V_fem, "V_g": Vg, "F": z["surf_F"], "u": u_surf, "prox": z["prox_surf"], "dist": z["dist_surf"], "Tf_ref": Tf_ref}


def femur_local(Tf_ref):
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    V, F = M.poly_arrays(M.read_vtp(Path(os.environ["MIMDT_WORK"]) / "meshes/reference/femur.vtp"))
    Vg = (V - o) @ M_LPS2G.T / 1000.0
    Tfi = np.linalg.inv(Tf_ref)
    return M.arrays_poly(Vg @ Tfi[:3, :3].T + Tfi[:3, 3], F)


def rel_patella(Tf, Tp, Tf_ref, Tp_ref):
    """Patella motion relative to the femur, w.r.t. the MRI pose, expressed in femur coordinates."""
    return np.linalg.inv(Tf) @ Tp @ np.linalg.inv(np.linalg.inv(Tf_ref) @ Tp_ref)


def write_bin(path, frames_local, V0_local, scale=None):
    """int16-quantized displacements (femur frame) relative to V0; returns decode scale and error."""
    D = np.stack(frames_local) - V0_local[None]
    s = scale or (np.abs(D).max() / 32000.0 + 1e-12)
    q = np.round(D / s).astype(np.int16)
    err = np.abs(q * s - D).max()
    path.write_bytes(q.tobytes())
    return float(s), float(err)


def main():
    OUT.mkdir(parents=True, exist_ok=True); WEB.mkdir(parents=True, exist_ok=True)
    sweep = json.load(open(MOT / "knee_sweep.json"))
    sim = load_sim(sweep)
    Tf_ref = sim["Tf_ref"]; Tp_ref = T34(sweep["reference_pose_bodies"]["patella_r"])
    model = GeometricVL(sim, femur_local(Tf_ref))
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    p_loc = insertion_in_patella(json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))["path_points"],
                                 o, M_LPS2G, Tf_ref, Tp_ref)
    P_ref_rel = np.linalg.inv(Tf_ref) @ Tp_ref
    p0 = (P_ref_rel @ np.r_[p_loc, 1])[:3]
    def distal_A(P_rel):   # P_rel = patella pose in femur frame at time t
        return line_of_action_transform(model.cp, p0, (P_rel @ np.r_[p_loc, 1])[:3])
    rep = {"method": __doc__.split("\n")[2:9], "n_vertices": int(len(model.V0)), "n_faces": int(len(model.F)),
           "rest_volume_ml": model.vol0 * 1e6, "line_of_action_rest_mm": model.L0 * 1000, "sequences": {}}
    # knee sweep (for geometry-vs-FEM comparison)
    Pk = [T34(p) for p in sweep["patella_in_femur"]]
    sweep_states, sweep_metrics = [], []
    for kd, P in zip(sweep["knee_deg"], Pk):
        A = distal_A(P)
        t0 = time.perf_counter(); V, info = model.deform(A); dt = time.perf_counter() - t0
        m = model.metrics(V, A, info["V_lbs"]); m.update(knee_deg=kd, stretch=info["stretch"], alpha=info["alpha"], runtime_ms=dt * 1000)
        sweep_metrics.append(m); sweep_states.append(V)
    np.savez_compressed(Path(os.environ["MIMDT_WORK"]) / "fem/vl/geometric_knee_sweep.npz", knee_deg=np.array(sweep["knee_deg"]),
                        V_femur_frame=np.stack(sweep_states), V0=model.V0, F=model.F)
    rep["knee_sweep"] = sweep_metrics
    # motion sequences
    for f, key, step in [("motion_opencap_squats.json", "opencap_squats", 1), ("motion_uci_seated_extension.json", "uci_seated_extension", 2)]:
        mo = json.load(open(MOT / f))
        Tf = [T34(x) for x in mo["bodies"]["femur_r"]][::step]; Tp = [T34(x) for x in mo["bodies"]["patella_r"]][::step]
        frames, mets, rt = [], [], []
        for a, b in zip(Tf, Tp):
            A = distal_A(np.linalg.inv(a) @ b)
            t0 = time.perf_counter(); V, info = model.deform(A); rt.append(time.perf_counter() - t0)
            frames.append(V)
            if len(frames) % 5 == 1:
                mm = model.metrics(V, A, info["V_lbs"]); mm["stretch"] = info["stretch"]; mets.append(mm)
        s, err = write_bin(WEB / f"geometric_{key}.bin", frames, model.V0)
        keys = mets[0].keys()
        rep["sequences"][key] = {"n_frames": len(frames), "time_step_s": float(np.median(np.diff(mo["time"]))) * step,
                                 "runtime_ms_per_frame": {"mean": float(np.mean(rt) * 1000), "max": float(np.max(rt) * 1000)},
                                 "quantization_scale_m": s, "quantization_max_err_m": err, "bin": f"deformation/geometric_{key}.bin",
                                 "metrics_every_5th_frame": {k: {"min": float(np.min([m[k] for m in mets])), "max": float(np.max([m[k] for m in mets]))} for k in keys}}
        print(key, rep["sequences"][key]["metrics_every_5th_frame"]["volume_rel_err"], rep["sequences"][key]["runtime_ms_per_frame"])
    # reference surface for the web (femur frame and ground) + attachment indices
    np.save(Path(os.environ["MIMDT_WORK"]) / "fem/vl/geom_V0_femur.npy", model.V0)
    json.dump({"V0_femur_frame": model.V0.round(7).tolist(), "V0_ground_mri": sim["V_g"].round(7).tolist(), "F": model.F.tolist(),
               "prox": sim["prox"].tolist(), "dist": sim["dist"].tolist(), "u": model.u.round(4).tolist(),
               "femur_ref_pose": Tf_ref[:3, :].round(8).tolist()}, open(WEB / "vl_surface.json", "w"))
    json.dump(rep, open(OUT / "geometric_model.json", "w"), indent=1)
    print(json.dumps({k: rep[k] for k in ["n_vertices", "rest_volume_ml", "line_of_action_rest_mm"]}, indent=1))
    km = rep["knee_sweep"]
    for m in km[::8]:
        print({k: round(v, 4) if isinstance(v, float) else v for k, v in m.items()})


if __name__ == "__main__":
    main()
