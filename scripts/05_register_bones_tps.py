"""P4a — MRI → OpenSim functional personalization: bone-wise similarity registration + TPS.

For each OpenSim body (pelvis, femur_r, tibia_r [+fibula], patella_r):
  1. similarity ICP (trimmed, symmetric) of the generic Rajagopal bone geometry (body frame, m) onto the
     subject bone surface reconstructed from the MRI reference labels (LPS, mm);
  2. non-rigid refinement with a 3-D thin-plate (biharmonic, φ(r)=r) spline fitted on surface
     correspondences, with 20 % of the correspondences held out for validation;
  3. warping of every muscle path point and wrap-object centre attached to that body.
Independent checks (never used in fitting): femoral-head sphere fit (hip-joint centre), epicondylar
and malleolar midpoints vs. the model's knee/ankle joint locations.
Outputs: results/personalization/*.json (small, published) and $MIMDT_WORK/personalization/*.npz.
"""
import json, sys, os, xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
from scipy.interpolate import RBFInterpolator

from mimdt import ROOT
from mimdt.geometry import similarity_umeyama, apply
from mimdt import meshing as M

EXT = Path(os.environ["MIMDT_EXTERNAL"]) / "thin-plate-spline_personalised_muscoloskeletal_model/folder/example"
OSIM = EXT / "templates/RajagopalModified_generic_copy.osim"
GEOM = EXT / "model_update/Geometry"
SUBJ = Path(os.environ["MIMDT_WORK"]) / "meshes" / "reference"
# V4: --out-tag writes a new versioned output set (default keeps the historical location for exact reproduction of V1-V3)
_TAG = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--out-tag=")), "")
OUT = ROOT / "results" / ("personalization" + (f"_{_TAG}" if _TAG else ""))
WOUT = Path(os.environ["MIMDT_WORK"]) / ("personalization" + (f"_{_TAG}" if _TAG else ""))
# V4 fix: path points / wrap centres / joint checks are warped with the SAME fitted interpolator that was validated
# (historical behaviour, kept selectable for comparison: refit a second smoothed RBF to the fitted outputs).
LEGACY_REFIT = "--legacy-refit" in sys.argv
# OpenSim body axes (x anterior, y superior, z right) expressed in LPS for the anatomical (supine, extended) pose
R0 = np.array([[0, 0, -1], [-1, 0, 0], [0, 1, 0]], float)
BODIES = {
    "pelvis": {"generic": ["r_pelvis.vtp", "l_pelvis.vtp", "sacrum.vtp"], "subject": ["pelvis"], "partial": True},
    "femur_r": {"generic": ["r_femur.vtp"], "subject": ["femur"], "partial": False},
    "tibia_r": {"generic": ["r_tibia.vtp", "r_fibula.vtp"], "subject": ["tibia", "fibula"], "partial": False},
    "patella_r": {"generic": ["r_patella.vtp"], "subject": ["patella"], "partial": False},
    "talus_r": {"generic": ["r_talus.vtp"], "subject": ["talus"], "partial": False},
    # generic r_foot includes metatarsals; the UM reference has no metatarsal segments -> subject is a subset
    "calcn_r": {"generic": ["r_foot.vtp"], "subject": ["calcaneus", "navicular", "cuboid", "lateral_cuneiform",
                                                      "intermediate_cuneiform", "medial_cuneiform"], "partial": True},
}
RNG = np.random.default_rng(0)


def load_cat(paths, reader):
    Vs, Fs, off = [], [], 0
    for p in paths:
        V, F = M.poly_arrays(reader(p)); Vs.append(V); Fs.append(F + off); off += len(V)
    return np.vstack(Vs), np.vstack(Fs)


def icp_similarity(G, S, T0, partial, iters=150, trim=0.9, rigid_iters=40):
    """Two-stage trimmed ICP. G: generic samples (m, body), S: subject samples (mm, LPS).
    Stage 1 (rigid, scale fixed at the length-based initial estimate) avoids the scale drift observed
    in E06; stage 2 releases the isotropic scale. Returns 4x4 T: body(m)->LPS(mm) and RMS history."""
    T = T0.copy()
    s_fixed = np.cbrt(np.linalg.det(T0[:3, :3]))
    treeS = cKDTree(S)
    hist = []
    for it in range(iters):
        Gt = apply(T, G)
        pairs_src, pairs_dst, dists = [], [], []
        if not partial:  # generic -> subject correspondences (subject may be partial for the pelvis)
            d, j = treeS.query(Gt); pairs_src.append(G); pairs_dst.append(S[j]); dists.append(d)
        treeG = cKDTree(Gt)
        d2, i2 = treeG.query(S); pairs_src.append(G[i2]); pairs_dst.append(S); dists.append(d2)
        src, dst, dd = np.vstack(pairs_src), np.vstack(pairs_dst), np.concatenate(dists)
        keep = dd <= np.quantile(dd, trim)
        if it < rigid_iters:
            Tr, _, R, t = similarity_umeyama(s_fixed * src[keep], dst[keep], with_scale=False)
            T = np.eye(4); T[:3, :3] = s_fixed * R; T[:3, 3] = t
        else:
            T, *_ = similarity_umeyama(src[keep], dst[keep])
        hist.append(float(np.sqrt((dd[keep] ** 2).mean())))
        if it > rigid_iters + 10 and abs(hist[-2] - hist[-1]) < 1e-5:
            break
    return T, hist


def sym_mean_dist(T, G, S):
    Gt = apply(T, G)
    return float((cKDTree(S).query(Gt)[0].mean() + cKDTree(Gt).query(S)[0].mean()) / 2)


def fps(P, k):
    idx = [int(RNG.integers(len(P)))]
    d = np.linalg.norm(P - P[idx[0]], axis=1)
    for _ in range(k - 1):
        i = int(d.argmax()); idx.append(i); d = np.minimum(d, np.linalg.norm(P - P[i], axis=1))
    return np.array(idx)


def fit_tps(Gs_mm, subj_poly, n_ctrl=500, holdout=0.2, lambdas=(30.0, 10.0, 3.0, 1.0)):
    """TPS from similarity-aligned generic points (mm) to subject surface; returns interpolator + validation."""
    ctrl = Gs_mm[fps(Gs_mm, n_ctrl)]
    perm = RNG.permutation(len(ctrl)); nh = int(holdout * len(ctrl))
    test, train = ctrl[perm[:nh]], ctrl[perm[nh:]]
    def closest(P):
        loc = M.vtk.vtkCellLocator(); loc.SetDataSet(subj_poly); loc.BuildLocator()
        out = np.empty_like(P); cp = [0.0] * 3; c = M.vtk.reference(0); s = M.vtk.reference(0); d2 = M.vtk.reference(0.0)
        for i, p in enumerate(P):
            loc.FindClosestPoint(p, cp, c, s, d2); out[i] = cp
        return out
    cur = train.copy(); tps = None
    for lam in lambdas:
        tgt = closest(cur)
        tps = RBFInterpolator(train, tgt, kernel="linear", smoothing=lam, degree=1)
        cur = tps(train)
    # validation on held-out surface points: distance of warped point to subject surface
    w_test = tps(test)
    d_test = np.linalg.norm(w_test - closest(w_test), axis=1)
    d_sim = np.linalg.norm(test - closest(test), axis=1)
    disp = np.linalg.norm(tps(ctrl) - ctrl, axis=1)
    return tps, {"n_ctrl_train": int(len(train)), "n_holdout": int(nh), "kernel": "phi(r)=r (3-D biharmonic TPS), affine part",
                 "smoothing_schedule": list(lambdas),
                 "holdout_dist_after_similarity_mm": {"mean": float(d_sim.mean()), "p95": float(np.percentile(d_sim, 95))},
                 "holdout_dist_after_tps_mm": {"mean": float(d_test.mean()), "p95": float(np.percentile(d_test, 95))},
                 "tps_displacement_mm": {"mean": float(disp.mean()), "max": float(disp.max())}}, (train.copy(), tgt.copy(), float(lambdas[-1]), tps(train))


def sphere_fit(P):
    A = np.c_[2 * P, np.ones(len(P))]; b = (P ** 2).sum(1)
    x, *_ = np.linalg.lstsq(A, b, rcond=None)
    c = x[:3]; r = np.sqrt(x[3] + c @ c)
    return c, float(r), float(np.abs(np.linalg.norm(P - c, axis=1) - r).mean())


def parse_osim(path):
    r = ET.parse(path).getroot()
    pts = []
    for m in r.iter():
        if m.tag.endswith("Muscle") and m.get("name"):
            for pp in m.iter():
                if pp.tag.endswith("PathPoint"):
                    body = pp.findtext("socket_parent_frame").split("/")[-1]
                    pts.append({"muscle": m.get("name"), "point": pp.get("name"), "body": body, "type": pp.tag,
                                "loc": [float(x) for x in pp.findtext("location").split()]})
    wraps = []
    for b in r.iter("Body"):
        for w in b.iter():
            if w.tag.startswith("Wrap") and w.tag != "WrapObjectSet":
                wraps.append({"name": w.get("name"), "type": w.tag, "body": b.get("name"),
                              "translation": [float(x) for x in w.findtext("translation").split()],
                              "radius": float(w.findtext("radius")) if w.findtext("radius") else None})
    joints = {}
    for j in r.iter():
        if j.tag.endswith("Joint") and j.get("name") in ("hip_r", "walker_knee_r", "ankle_r"):
            for f in j.iter("PhysicalOffsetFrame"):
                if f.findtext("socket_parent").endswith(("pelvis", "femur_r", "tibia_r")) and "offset" in f.get("name"):
                    par = f.findtext("socket_parent").split("/")[-1]
                    joints.setdefault(j.get("name"), {})[par] = [float(x) for x in f.findtext("translation").split()]
    return pts, wraps, joints


def main():
    OUT.mkdir(parents=True, exist_ok=True); WOUT.mkdir(parents=True, exist_ok=True)
    pts, wraps, joints = parse_osim(OSIM)
    res, tps_models = {"R0_opensim_to_LPS": R0.tolist(), "bodies": {}}, {}
    subj_polys = {}; fitted_by_body = {}; controls_by_body = {}
    for body, cfg in BODIES.items():
        Vg, Fg = load_cat([GEOM / g for g in cfg["generic"]], M.read_vtp)
        Vs, Fs = load_cat([SUBJ / f"{s}.vtp" for s in cfg["subject"]], M.read_vtp)
        polyS = M.arrays_poly(Vs, Fs); subj_polys[body] = polyS
        G = M.sample_surface(Vg, Fg, 6000, RNG); S = M.sample_surface(Vs, Fs, 15000, RNG)
        best = None
        for ang in [0, 10, -10, 20, -20]:  # multi-start about the long axis around the anatomical-pose prior
            a = np.deg2rad(ang); Ry = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
            R = R0 @ Ry
            # length-based scale (mm per m): subject vs generic extent along the long (superior) axis
            s0 = float(np.ptp(S @ R[:, 1]) / np.ptp(G[:, 1])) if not cfg["partial"] else 1000.0
            T0 = np.eye(4); T0[:3, :3] = s0 * R
            # partial subject: align with the centroid of the first generic part (right hemipelvis)
            g_ref = G.mean(0) if not cfg["partial"] else M.poly_arrays(M.read_vtp(GEOM / cfg["generic"][0]))[0].mean(0)
            T0[:3, 3] = S.mean(0) - s0 * R @ g_ref
            T, hist = icp_similarity(G, S, T0, cfg["partial"])
            score = hist[-1] if cfg["partial"] else sym_mean_dist(T, G, S)  # select by symmetric distance
            if best is None or score < best[3]:
                best = (T, ang, hist, score, s0)
        T, ang, hist, score, s0 = best
        s = float(np.cbrt(np.linalg.det(T[:3, :3]))); R = T[:3, :3] / s
        polyG = M.arrays_poly(apply(T, Vg), Fg)
        dsim = M.surface_distance(polyS, polyG, n=15000) if not cfg["partial"] else None
        Gs_mm = apply(T, M.sample_surface(Vg, Fg, 8000, RNG))
        if cfg["partial"]:  # only generic points that have subject support within 15 mm take part in the TPS
            d, _ = cKDTree(S).query(Gs_mm); Gs_mm = Gs_mm[d < 15]
        tps, tps_val, (ctrl_src, ctrl_dst_raw, ctrl_lam, ctrl_fitted) = fit_tps(Gs_mm, polyS)
        tps_models[body] = (ctrl_src, ctrl_fitted); fitted_by_body[body] = tps; controls_by_body[body] = (ctrl_src, ctrl_dst_raw, ctrl_lam)
        warped = M.arrays_poly(tps(apply(T, Vg)), Fg)
        dtps = M.surface_distance(polyS, warped, n=15000) if not cfg["partial"] else None
        res["bodies"][body] = {"generic_meshes": cfg["generic"], "subject_structures": cfg["subject"], "partial_subject": cfg["partial"],
                               "T_body_m_to_LPS_mm": T.tolist(), "scale_mm_per_m": s, "rotation": R.tolist(), "init_yaw_deg": ang, "init_scale_length_based": float(s0), "selection_score_mm": score,
                               "icp_trimmed_rms_mm": hist[-1], "icp_iterations": len(hist),
                               "surface_dist_similarity_mm": dsim, "surface_dist_tps_mm": dtps, "tps": tps_val}
        M.write_vtp(warped, WOUT / f"generic_{body}_tps_warped.vtp")
        print(body, "scale", round(s, 1), "rms", round(hist[-1], 2), "tps holdout", tps_val["holdout_dist_after_tps_mm"])
    # historical file (fitted outputs as 'dst', tagged) + V4 schema with the raw final targets and hyper-parameters
    np.savez_compressed(WOUT / "tps_controls.npz", **{f"{b}_src": v[0] for b, v in tps_models.items()}, **{f"{b}_dst": v[1] for b, v in tps_models.items()})
    np.savez_compressed(WOUT / "tps_controls_v2.npz", schema=np.array("mimdt.tps_controls/2"), units=np.array("LPS mm"), kernel=np.array("linear"), degree=np.array(1),
                        **{f"{b}_src": v[0] for b, v in controls_by_body.items()}, **{f"{b}_dst_raw": v[1] for b, v in controls_by_body.items()},
                        **{f"{b}_smoothing": np.array(v[2]) for b, v in controls_by_body.items()})
    res["tps_mode"] = "legacy_refit (historical)" if LEGACY_REFIT else "single_fit (V4: the validated interpolator is used for every warped point)"

    def warp(body, loc_m):
        T = np.array(res["bodies"][body]["T_body_m_to_LPS_mm"])
        x = apply(T, np.atleast_2d(loc_m))
        if LEGACY_REFIT:
            src, dst = tps_models[body]
            return x, RBFInterpolator(src, dst, kernel="linear", smoothing=1.0, degree=1)(x)
        return x, fitted_by_body[body](x)

    # ---- warp muscle path points & wrap centres ----
    wp = []
    for p in pts:
        if p["body"] in BODIES:
            sim, tp = warp(p["body"], p["loc"])
            wp.append({**p, "lps_similarity_mm": sim[0].round(3).tolist(), "lps_tps_mm": tp[0].round(3).tolist(),
                       "tps_minus_similarity_mm": float(np.linalg.norm(tp[0] - sim[0]))})
    ww = []
    for w in wraps:
        if w["body"] in BODIES:
            sim, tp = warp(w["body"], w["translation"])
            ww.append({**w, "lps_tps_mm": tp[0].round(3).tolist(), "radius_scaled_m": (w["radius"] or 0) * res["bodies"][w["body"]]["scale_mm_per_m"] / 1000})
    json.dump({"path_points": wp, "wrap_objects": ww, "note": "generic Rajagopal path points mapped with similarity+TPS; atlas prior, not image-confirmed attachments"},
              open(OUT / "warped_muscle_points.json", "w"), indent=1)

    # ---- independent anatomical checks ----
    chk = {}
    Vf, Ff = M.poly_arrays(subj_polys["femur_r"])
    hjc_model_fem = warp("femur_r", [0, 0, 0])[1][0]  # femur origin = HJC in Rajagopal
    sel = Vf[np.linalg.norm(Vf - hjc_model_fem, axis=1) < 30]
    for _ in range(4):
        c, r, err = sphere_fit(sel)
        sel = Vf[np.abs(np.linalg.norm(Vf - c, axis=1) - r) < 4]
        sel = sel[np.linalg.norm(sel - c, axis=1) < r + 4]
    hjc_img = c
    hjc_from_pelvis = warp("pelvis", joints["hip_r"]["pelvis"])[1][0]
    chk["hip_joint_centre"] = {"femoral_head_sphere_fit_lps_mm": c.round(2).tolist(), "radius_mm": r, "fit_residual_mm": err,
                               "n_vertices": int(len(sel)),
                               "err_femur_registration_mm": float(np.linalg.norm(hjc_model_fem - hjc_img)),
                               "err_pelvis_registration_mm": float(np.linalg.norm(hjc_from_pelvis - hjc_img))}
    # knee: transepicondylar midpoint (extreme medial/lateral femur points in distal 12 %)
    Tf = np.array(res["bodies"]["femur_r"]["T_body_m_to_LPS_mm"]); Rf = Tf[:3, :3] / np.cbrt(np.linalg.det(Tf[:3, :3]))
    z_sup = Rf[:, 1]; z_right = Rf[:, 2]
    h = Vf @ z_sup; dist = Vf[h < h.min() + 0.12 * np.ptp(h)]
    lat, med = dist[(dist @ z_right).argmax()], dist[(dist @ z_right).argmin()]
    knee_img = (lat + med) / 2
    knee_model = warp("femur_r", joints["walker_knee_r"]["femur_r"])[1][0]
    chk["knee_joint_centre"] = {"epicondylar_midpoint_lps_mm": knee_img.round(2).tolist(), "epicondylar_width_mm": float(np.linalg.norm(lat - med)),
                                "model_knee_frame_lps_mm": knee_model.round(2).tolist(), "err_mm": float(np.linalg.norm(knee_model - knee_img)),
                                "method": "extreme points along registered femur ML axis in distal 12% (heuristic landmark)"}
    Vt, _ = M.poly_arrays(M.read_vtp(SUBJ / "tibia.vtp")); Vb, _ = M.poly_arrays(M.read_vtp(SUBJ / "fibula.vtp"))
    Tt = np.array(res["bodies"]["tibia_r"]["T_body_m_to_LPS_mm"]); Rt = Tt[:3, :3] / np.cbrt(np.linalg.det(Tt[:3, :3]))
    ht = Vt @ Rt[:, 1]; dt = Vt[ht < ht.min() + 0.08 * np.ptp(ht)]
    medm = dt[(dt @ Rt[:, 2]).argmin()]
    latm = Vb[(Vb @ Rt[:, 1]).argmin()]
    ank_img = (medm + latm) / 2
    ank_model = warp("tibia_r", joints["ankle_r"]["tibia_r"])[1][0]
    chk["ankle_joint_centre"] = {"malleolar_midpoint_lps_mm": ank_img.round(2).tolist(), "intermalleolar_width_mm": float(np.linalg.norm(medm - latm)),
                                 "model_ankle_frame_lps_mm": ank_model.round(2).tolist(), "err_mm": float(np.linalg.norm(ank_model - ank_img)),
                                 "method": "most medial distal-tibia point + most distal fibula point (heuristic landmark)"}
    res["independent_checks"] = chk
    res["image_landmarks_lps_mm"] = {"hjc": hjc_img.tolist(), "knee_epicondylar_mid": knee_img.tolist(), "lat_epicondyle": lat.tolist(),
                                    "med_epicondyle": med.tolist(), "ankle_mid": ank_img.tolist(), "med_malleolus": medm.tolist(), "lat_malleolus": latm.tolist()}
    res["joints_generic_body_m"] = joints
    json.dump(res, open(OUT / "registration.json", "w"), indent=1)
    print(json.dumps(chk, indent=1))
    vl = [p for p in wp if p["muscle"] == "vaslat_r"]
    print("VL path points (TPS, LPS mm):", [(p["point"], p["body"], p["lps_tps_mm"]) for p in vl])


if __name__ == "__main__":
    main()
