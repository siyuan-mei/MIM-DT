"""E17-E19 inputs: recorded trajectories for the driven FEM, static obstacle meshes, initial-penetration and attachment
diagnostics (incl. attachment patches drawn on the source MRI slices).

Trajectory files ($MIMDT_WORK/fem/traj/<name>.txt): rows "t_s knee_deg activation"; header comments carry provenance.
  uci_full / uci_full_passive      UCI subject N1 seated extension, goniometer + VM activation (VL proxy), same device clock
  uci_cycle / uci_cycle_passive    one representative complete contraction-relaxation cycle of the same trace
  opencap_passive                  OpenCap squat knee angle (video-derived IK, other person), activation 0 (no EMG exists)
  st_k<K>_a<A>                     static protocol: knee K, activation A held for 1 s (posture / activation comparisons)
Obstacles (ground frame, m, MRI pose = femur-fixed simulation frame): femur_ground.obj (existing), vi_ground.obj.
"""
import json, os
from pathlib import Path
import numpy as np
import trimesh

from mimdt import ROOT
from mimdt import meshing as M

W = Path(os.environ["MIMDT_WORK"]); FV = W / "fem/vl"; TR = W / "fem/traj"; TR.mkdir(parents=True, exist_ok=True)
WEB = ROOT / "web/public/demo-data"; OUT = ROOT / "results/deformation"; FIG = ROOT / "results/figures"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
reg = json.load(open(ROOT / "results/personalization/registration.json"))
O = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
to_g = lambda P: (np.asarray(P) - O) @ M_LPS2G.T / 1000.0
to_lps = lambda G: np.asarray(G) * 1000.0 @ M_LPS2G + O     # inverse (M orthogonal)


def validate_traj(t, k, a, name="traj"):
    """V4 input gate (zip() would silently truncate): equal 1-D shapes, finite, strictly increasing time, activation in [0, 1]."""
    t, k, a = (np.asarray(x, float) for x in (t, k, a))
    if not (t.ndim == k.ndim == a.ndim == 1) or not (len(t) == len(k) == len(a)) or len(t) < 2:
        raise ValueError(f"{name}: shape mismatch t{t.shape} k{k.shape} a{a.shape}")
    for nm, x in (("t", t), ("knee", k), ("activation", a)):
        if not np.isfinite(x).all(): raise ValueError(f"{name}: non-finite {nm}")
    if not (np.diff(t) > 0).all(): raise ValueError(f"{name}: time not strictly increasing")
    if a.min() < 0 or a.max() > 1: raise ValueError(f"{name}: activation outside [0, 1] ({a.min()}, {a.max()})")
    return t, k, a


def check_emg_channel(x, name):
    """reject an unusable (flat or non-finite) EMG-derived channel explicitly instead of driving the solver with it."""
    x = np.asarray(x, float)
    if not np.isfinite(x).all() or np.ptp(x) <= 1e-9: raise ValueError(f"{name}: flat or non-finite channel")
    return x


def write_traj(name, t, k, a, note):
    t, k, a = validate_traj(t, k, a, name)
    with open(TR / f"{name}.txt", "w") as f:
        f.write(f"# {note}\n# columns: t_s knee_deg activation\n")
        for x in zip(t, k, a): f.write("%.5f %.5f %.6f\n" % x)
    return {"name": name, "n": int(len(t)), "duration_s": float(t[-1] - t[0]), "knee_range_deg": [float(np.min(k)), float(np.max(k))],
            "activation_range": [float(np.min(a)), float(np.max(a))], "note": note}


def trajectories():
    m = json.load(open(WEB / "motion/uci_seated_extension.json")); e = json.load(open(WEB / "signals/emg_uci_n1_seated.json"))
    t = np.array(e["time"]); k = np.array(e["knee_deg"]); a = check_emg_channel(e["channels"]["VM"]["activation_50hz"], "VM activation")
    validate_traj(t, k, a, "uci_full")
    km = np.asarray(m["q"]["knee_angle_r"], float); tm = np.asarray(m["time"], float) if "time" in m else t
    if km.shape != k.shape or not np.allclose(k, km) or not np.allclose(tm, t, atol=1e-9):
        raise ValueError("UCI motion and EMG export are not on the same clock/angle samples")
    src = "UCI EMG subject N1 seated knee extension (CC BY 4.0), goniometer + sEMG same device; VM activation as VL proxy; other person than MRI"
    out = [write_traj("uci_full", t, k, a, src), write_traj("uci_full_passive", t, k, 0 * a, src + "; activation set to 0 (control)")]
    from scipy.signal import find_peaks
    pk, _ = find_peaks(a, height=0.3, distance=50)
    med = np.median(a[pk]); p = pk[np.argmin(np.abs(a[pk] - med))]          # peak closest to the median peak amplitude
    lo = p - 1
    while lo > 0 and not (a[lo] <= a[lo - 1] and a[lo] < 0.1): lo -= 1      # preceding local minimum (relaxed)
    hi = p + 1
    while hi < len(a) - 1 and not (a[hi] <= a[hi + 1] and a[hi] < 0.1): hi += 1
    sl = slice(lo, hi + 1); tc = t[sl] - t[lo]
    cyc = f"{src}; cycle t = {t[lo]:.2f}-{t[hi]:.2f} s of the trial (peak a = {a[p]:.3f} at {t[p]:.2f} s, median of {len(pk)} peaks)"
    out += [write_traj("uci_cycle", tc, k[sl], a[sl], cyc), write_traj("uci_cycle_passive", tc, k[sl], 0 * a[sl], cyc + "; activation 0 (control)")]
    o = json.load(open(WEB / "motion/opencap_squats.json"))
    to = np.array(o["time"]); ko = np.array(o["q"]["knee_angle_r"])
    out.append(write_traj("opencap_passive", to - to[0], ko, 0 * ko, "OpenCap public session squats (provided IK of another person, raw video not rerun); "
                          "no EMG exists -> passive (activation 0)"))
    for K in (25, 70):
        for A in (0.0, 0.4, 0.9):
            if K == 70 and A == 0.9: continue
            out.append(write_traj(f"st_k{K}_a{A}", np.array([0.0, 1.0]), np.array([K, K], float), np.array([A, A]),
                                  f"static protocol: knee {K} deg, activation {A} held 1 s after a 1 s activation ramp"))
    return out, {"cycle_index_range": [int(lo), int(hi)], "peaks_idx": pk.tolist(), "peaks_a": a[pk].round(4).tolist()}


def write_obj(path, V, F):
    with open(path, "w") as f:
        f.writelines("v %.7f %.7f %.7f\n" % tuple(v) for v in V); f.writelines("f %d %d %d\n" % tuple(x + 1) for x in F)


def obstacles_and_contact():
    """VI obstacle + initial penetration of the VL rest surface into femur / VI (signed distance, + = inside)."""
    z = np.load(FV / "vl_sim.npz"); Vs = z["surf_V_g"]; Fs = z["surf_F"]
    res = {}
    meshes = {}
    for name, nt in [("femur", 6000), ("vastus_intermedius", 6000)]:
        poly = M.read_vtp(W / f"meshes/reference/{name}.vtp", triangulate=False)
        dec = M.decimate(poly, 1 - nt / poly.GetNumberOfPolys()); V, F = M.poly_arrays(dec); Vg = to_g(V)
        tm = trimesh.Trimesh(Vg, F, process=True); meshes[name] = tm
        sd = trimesh.proximity.signed_distance(tm, Vs)       # + inside obstacle
        res[name] = {"watertight": bool(tm.is_watertight), "n_faces": int(len(tm.faces)),
                     "vl_vertices_inside": int((sd > 0).sum()), "vl_vertices_inside_frac": float((sd > 0).mean()),
                     "max_penetration_mm": float(max(sd.max(), 0) * 1000), "p99_penetration_mm": float(max(np.percentile(sd, 99), 0) * 1000),
                     "vl_vertices_within_1p5mm": int((np.abs(sd) < 0.0015).sum())}
        if name == "vastus_intermedius":
            # obstacle used for contact: VI surface pushed back locally where the VL rest surface already overlaps it, so the
            # simulation starts penetration-free (overlap = segmentation partial-volume / smoothing, not a physical state)
            Vo = tm.vertices.copy()
            if (sd > 0).any():
                vl = trimesh.Trimesh(Vs, Fs, process=False)
                for _ in range(3):
                    sdo = trimesh.proximity.signed_distance(vl, Vo)          # + = VI vertex inside VL
                    ins = sdo > -0.0003
                    if not ins.any(): break
                    _, _, tri = trimesh.proximity.closest_point(vl, Vo[ins])
                    nrm = vl.face_normals[tri]
                    Vo[ins] += nrm * (sdo[ins] + 0.0005)[:, None]          # along the outward VL normal to 0.5 mm outside
            to = trimesh.Trimesh(Vo, tm.faces, process=False)
            sd2 = trimesh.proximity.signed_distance(to, Vs)
            res[name]["obstacle_adjusted"] = {"moved_vertices": int((np.linalg.norm(Vo - tm.vertices, axis=1) > 1e-7).sum()),
                                              "max_move_mm": float(np.linalg.norm(Vo - tm.vertices, axis=1).max() * 1000),
                                              "vl_vertices_inside_after": int((sd2 > 0).sum()), "max_penetration_after_mm": float(max(sd2.max(), 0) * 1000)}
            write_obj(FV / "vi_ground.obj", Vo, tm.faces)
    return res, meshes


def attachment_diagnostics(meshes):
    z = np.load(FV / "vl_sim.npz"); Vs = z["surf_V_g"]; prox_s = z["prox_surf"]; dist_s = z["dist_surf"]
    fem_tm = meshes["femur"]; vi_tm = meshes["vastus_intermedius"]
    d_fem = np.abs(trimesh.proximity.signed_distance(fem_tm, Vs)) * 1000
    d_vi = np.abs(trimesh.proximity.signed_distance(vi_tm, Vs)) * 1000
    hgt = (Vs[:, 1] - Vs[:, 1].min()) / np.ptp(Vs[:, 1])            # ground y = superior
    w = json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))["path_points"]
    P1 = to_g(next(p for p in w if p["point"] == "vaslat_r-P1")["lps_tps_mm"]); P2 = to_g(next(p for p in w if p["point"] == "vaslat_r-P2")["lps_tps_mm"])
    cand = {}
    for d in (2.5, 4.0, 6.0):
        idx = np.where((d_fem < d) & (hgt > 0.15))[0]
        cand[str(d)] = {"n_surface_vertices": int(len(idx)), "surface_fraction": float(len(idx) / len(Vs)),
                        "height_fraction_range": [float(hgt[idx].min()), float(hgt[idx].max())] if len(idx) else None,
                        "dist_P1_to_patch_mm": float(np.linalg.norm(Vs[idx] - P1, axis=1).min() * 1000) if len(idx) else None}
    rep = {"definition_current": "proximal = VL surface within 2.5 mm of femur and height > 15 % of VL length; distal = within 2.5 mm of quadriceps tendon/patella",
           "current_prox_surface_vertices": int(len(prox_s)), "current_dist_surface_vertices": int(len(dist_s)),
           "current_prox_height_fraction": [float(hgt[prox_s].min()), float(hgt[prox_s].max())],
           "current_dist_height_fraction": [float(hgt[dist_s].min()), float(hgt[dist_s].max())],
           "opensim_P1_to_current_prox_mm": float(np.linalg.norm(Vs[prox_s] - P1, axis=1).min() * 1000),
           "opensim_P2_to_current_prox_mm": float(np.linalg.norm(Vs[prox_s] - P2, axis=1).min() * 1000),
           "candidates_by_distance_mm": cand,
           "vl_vi_interface": {"vertices_within_1p5mm_of_VI": int((d_vi < 1.5).sum()), "fraction": float((d_vi < 1.5).mean()),
                               "height_fraction_range": [float(hgt[d_vi < 1.5].min()), float(hgt[d_vi < 1.5].max())] if (d_vi < 1.5).any() else None},
           "vl_femur_within_1p5mm": int((d_fem < 1.5).sum())}
    # variant B3 (anatomical prior, NOT image-confirmed): aponeurotic origin along the lateral lip of the linea aspera via
    # the lateral intermuscular septum = VL surface within 10 mm of the femur between 45 % and 97 % of VL height,
    # added to the existing trochanteric contact patch; distal patch excluded.
    s2f = z["surf2fem"]
    strip = np.setdiff1d(np.union1d(np.where((d_fem < 10.0) & (hgt > 0.45) & (hgt < 0.97))[0], prox_s), dist_s)
    np.savetxt(FV / "prox_strip_nodes.txt", s2f[strip], fmt="%d")
    rep["variant_origin_strip"] = {"definition": "VL surface within 10 mm of femur, 45-97 % height, plus the 2.5 mm trochanteric patch",
                                   "provenance": "anatomical prior (linea aspera / septum origin), not image-confirmed",
                                   "n_surface_vertices": int(len(strip)), "surface_fraction": float(len(strip) / len(Vs)),
                                   "height_fraction_range": [float(hgt[strip].min()), float(hgt[strip].max())],
                                   "dist_P1_to_patch_mm": float(np.linalg.norm(Vs[strip] - P1, axis=1).min() * 1000),
                                   "dist_P2_to_patch_mm": float(np.linalg.norm(Vs[strip] - P2, axis=1).min() * 1000)}
    return rep, d_fem, d_vi, P1, P2


def mri_figure(P1, P2):
    """Attachment patches, VL/VI/femur contours on axial slices of the source MRI (Dixon water) + lateral projection."""
    import nibabel as nib
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    from mimdt.geometry import LPS_TO_RAS
    PROC = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2" / "processed_v1"
    img = nib.load(str(PROC / "mri" / "t1_dixon_w.nii.gz")); A = LPS_TO_RAS @ img.affine; Ai = np.linalg.inv(A)
    vol = np.asanyarray(img.dataobj).astype(np.float32)
    z = np.load(FV / "vl_sim.npz"); Vs = z["surf_V_g"]; prox_s = z["prox_surf"]; dist_s = z["dist_surf"]
    L = to_lps(Vs)
    tm = {n: trimesh.Trimesh(*M.poly_arrays(M.read_vtp(W / f"meshes/reference/{n}.vtp", triangulate=False)), process=False)
          for n in ["vastus_lateralis", "vastus_intermedius", "femur"]}
    vox = lambda P: (np.c_[P, np.ones(len(P))] @ Ai.T)[:, :3]
    ax_k = int(np.argmax(np.abs(Ai[:3, 2]))); other = [i for i in range(3) if i != ax_k]
    zs = L[:, 2]; fr = [0.15, 0.35, 0.55, 0.75, 0.9]
    fig, axs = plt.subplots(1, 6, figsize=(22, 4.8), gridspec_kw={"width_ratios": [1, 1, 1, 1, 1, 0.8]})
    col = {"vastus_lateralis": "#ff4040", "vastus_intermedius": "#4a90ff", "femur": "#f0d060"}
    for a_, f in zip(axs[:5], fr):
        zc = zs.min() + f * np.ptp(zs); c0 = L[np.argmin(np.abs(zs - zc))]
        k = int(round(vox(c0[None])[0, ax_k])); sl = np.take(vol, k, axis=ax_k)
        a_.imshow(sl.T, cmap="gray", origin="lower", vmax=np.percentile(sl, 99.5))
        allp = []
        for n, m in tm.items():
            sec = m.section(plane_origin=[0, 0, zc], plane_normal=[0, 0, 1])
            if sec is None: continue
            for d in sec.discrete:
                v = vox(d); a_.plot(v[:, other[0]], v[:, other[1]], c=col[n], lw=1.1); allp.append(v)
        for idx, c, lab in [(prox_s, "#00ff00", "proximal fixed patch"), (dist_s, "#ff00ff", "distal plate patch")]:
            m_ = np.abs(zs[idx] - zc) < 4.0
            if m_.any(): v = vox(L[idx][m_]); a_.scatter(v[:, other[0]], v[:, other[1]], s=30, c=c, label=lab, zorder=5)
        if allp:
            P = np.vstack(allp); c = P.mean(0); r = max(np.ptp(P[:, other[0]]), np.ptp(P[:, other[1]])) * 0.75 + 10
            a_.set_xlim(c[other[0]] - r, c[other[0]] + r); a_.set_ylim(c[other[1]] - r, c[other[1]] + r)
        a_.set_title(f"axial, VL height {int(f * 100)} %", fontsize=9); a_.axis("off")
    from matplotlib.lines import Line2D
    axs[0].legend(handles=[Line2D([], [], c=col[n], label=n.replace("_", " ")) for n in col] +
                  [Line2D([], [], marker="o", ls="", c="#00ff00", label="proximal fixed patch"), Line2D([], [], marker="o", ls="", c="#ff00ff", label="distal plate patch")],
                  fontsize=7, loc="lower left")
    a_ = axs[5]; Vf = tm["femur"].vertices[::5]; Vi = tm["vastus_intermedius"].vertices[::5]
    a_.scatter(Vf[:, 1], Vf[:, 2], s=0.3, c="#c8b060", label="femur"); a_.scatter(Vi[:, 1], Vi[:, 2], s=0.3, c="#4a90ff", label="VI")
    a_.scatter(L[:, 1], L[:, 2], s=0.6, c="#ff4040", label="VL sim surface")
    a_.scatter(L[prox_s, 1], L[prox_s, 2], s=10, c="#00c000", label="proximal patch"); a_.scatter(L[dist_s, 1], L[dist_s, 2], s=10, c="#ff00ff", label="distal patch")
    p1, p2 = to_lps(P1[None])[0], to_lps(P2[None])[0]
    a_.scatter([p1[1], p2[1]], [p1[2], p2[2]], s=70, marker="x", c="k", label="OpenSim vaslat P1/P2 (TPS)")
    a_.set_aspect("equal"); a_.set_xlabel("LPS P (mm)"); a_.set_ylabel("LPS S (mm)"); a_.legend(fontsize=6, loc="lower left"); a_.set_title("lateral projection", fontsize=9)
    fig.suptitle("VL attachment candidates (2.5 mm contact proxies) and neighbour interfaces on the source MRI (UM case, Dixon water)", fontsize=11)
    fig.tight_layout(); fig.savefig(FIG / "fem_attachment_patches_mri.png", dpi=110); plt.close(fig)


def main():
    trajs, cyc = trajectories()
    contact, meshes = obstacles_and_contact()
    att, d_fem, d_vi, P1, P2 = attachment_diagnostics(meshes)
    try: mri_figure(P1, P2); fig_ok = True
    except Exception as ex: fig_ok = f"failed: {ex}"
    rep = {"trajectories": trajs, "uci_cycle": cyc, "initial_penetration": contact, "attachments": att, "mri_figure": fig_ok,
           "frame": "ground (x anterior, y superior, z right), m, MRI pose; femur fixed (simulation frame)"}
    json.dump(rep, open(OUT / "fem_trajectory_inputs.json", "w"), indent=1)
    print(json.dumps({k: rep[k] for k in ["initial_penetration", "attachments", "uci_cycle", "mri_figure"]}, indent=1))


if __name__ == "__main__":
    main()
