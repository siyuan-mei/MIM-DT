"""V2 — Scientific teaser from actual project assets.

Outputs
  web/public/demo-data/teaser/panel_*.png   text-free panels (captions are added by the bilingual website)
  results/figures/teaser_composite.png      high-resolution English composite (presentations), 300 dpi
Panels: (a) MRI + reference segmentation [observed + reference annotation], (b) reconstructed anatomy, reference vs
MuscleMap [inferred], (c) MRI-personalized functional model [inferred], (d) transferred squat [observed motion of a
DIFFERENT subject], (e) sEMG -> activation [measured, DIFFERENT subject], (f) FEM activation state [simulated].
Run: xvfb-run -a python scripts/14_render_teaser.py (imaging container v2)."""
import json, os
from pathlib import Path
import numpy as np
import nibabel as nib
import pyvista as pv
import matplotlib
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

from mimdt import ROOT
from mimdt.geometry import LPS_TO_RAS

pv.OFF_SCREEN = True
W = Path(os.environ["MIMDT_WORK"]); WEB = ROOT / "web/public/demo-data"; OUT = WEB / "teaser"; FIG = ROOT / "results/figures"
PROC = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2/processed_v1"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
reg = json.load(open(ROOT / "results/personalization/registration.json"))
O = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
anat = json.load(open(WEB / "anatomy/anatomy.json")); COL = {s["id"]: s["color"] for s in anat["structures"]}
ROLE = {"observed": "#2f6db5", "inferred": "#7a4ea0", "simulated": "#c46a1a", "validated": "#2e7d4f"}
BG = "white"


def load(rep, sid):
    p = W / "meshes" / rep / f"{sid}.vtp"
    if not p.exists(): return None
    m = pv.read(str(p)); m.points = (m.points - O) @ M_LPS2G.T / 1000.0
    return m


def cam(p, azim, elev, zoom):
    p.reset_camera(); b = np.array(p.bounds).reshape(3, 2); c = b.mean(1); r = np.linalg.norm(b[:, 1] - b[:, 0])
    a, e = np.radians(azim), np.radians(elev)
    p.camera.focal_point = c; p.camera.position = c + 2.4 * r * np.array([np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)])
    p.camera.up = (0, 1, 0); p.reset_camera(); p.camera.zoom(zoom)


def shot(p, name):
    p.screenshot(str(OUT / name), transparent_background=True); p.close()


def panel_mri():
    img = nib.load(str(PROC / "mri/t1_dixon_w.nii.gz")); I = np.asanyarray(img.dataobj).astype(np.float32)
    lay = np.asanyarray(nib.load(str(PROC / "ref/ref_structures_layered.nii.gz")).dataobj)
    meta = json.load(open(PROC / "ref/ref_structures_layered.json"))
    A = LPS_TO_RAS @ img.affine
    kL = int(np.argmax(np.abs(A[0, :3]))); kP = int(np.argmax(np.abs(A[1, :3]))); kS = int(np.argmax(np.abs(A[2, :3])))
    vl = lay[..., meta["layer_of"]["vastus_lateralis"]] == meta["labels"]["vastus_lateralis"]
    idx = int(np.argwhere(vl)[:, kL].mean())
    sl = np.take(I, idx, axis=kL); order = sorted([kP, kS]); ax = {k: i for i, k in enumerate(order)}
    sl = np.transpose(sl, (ax[kS], ax[kP]))
    if A[2, kS] > 0: sl = sl[::-1]
    if A[1, kP] < 0: sl = sl[:, ::-1]
    labs = {}
    for cid in ["vastus_lateralis", "femur", "patella", "tibia", "rectus_femoris", "biceps_femoris_lh", "gastrocnemius_lateral", "quadriceps_tendon"]:
        m = np.take(lay[..., meta["layer_of"][cid]] == meta["labels"][cid], idx, axis=kL)
        m = np.transpose(m, (ax[kS], ax[kP])); m = m[::-1] if A[2, kS] > 0 else m; m = m[:, ::-1] if A[1, kP] < 0 else m
        labs[cid] = m
    sp = np.linalg.norm(A[:3, :3], axis=0)
    rows = np.where(sl.max(1) > np.percentile(sl, 60))[0]; cols = np.where(sl.max(0) > np.percentile(sl, 60))[0]
    r0, r1 = max(rows.min() - 5, 0), rows.max() + 5; c0, c1 = max(cols.min() - 15, 0), cols.max() + 15
    r1 = min(r1, int(r0 + 0.62 * (r1 - r0)))  # thigh + knee region
    sl = sl[r0:r1, c0:c1]; labs = {k: v[r0:r1, c0:c1] for k, v in labs.items()}
    asp = sp[kS] / sp[kP]
    fig = plt.figure(figsize=(4, 4 * sl.shape[0] * asp / sl.shape[1]), dpi=200); axp = fig.add_axes([0, 0, 1, 1])
    lo, hi = np.percentile(sl, [1, 99.5]); axp.imshow(np.clip((sl - lo) / (hi - lo), 0, 1), cmap="gray", aspect=asp, interpolation="lanczos")
    for cid, m in labs.items():
        c = COL.get(cid, "#ffffff") if cid != "vastus_lateralis" else "#ff5a4f"
        axp.contour(m.astype(float), levels=[0.5], colors=[c], linewidths=1.6 if cid == "vastus_lateralis" else 0.9)
    axp.axis("off"); fig.savefig(OUT / "panel_a_mri.png", transparent=True); plt.close(fig)


def panel_anatomy():
    p = pv.Plotter(off_screen=True, window_size=(900, 1500)); p.set_background(BG)
    for sid in ["pelvis", "femur", "patella", "tibia", "fibula", "talus", "calcaneus"]:
        m = load("reference", sid); p.add_mesh(m, color="#e8dcc4", smooth_shading=True, ambient=0.3) if m is not None else None
    for sid, rep, col, op in [("vastus_lateralis", "reference", "#d9534f", 1.0), ("vastus_medialis", "reference", "#c97a5d", 0.9), ("rectus_femoris", "reference", "#b5483f", 0.9),
                              ("gastrocnemius_lateral", "reference", "#a85048", 0.85), ("biceps_femoris_lh", "reference", "#9e4a44", 0.85), ("quadriceps_tendon", "reference", "#f2efe6", 1.0),
                              ("patellar_ligament", "reference", "#f2efe6", 1.0)]:
        m = load(rep, sid); p.add_mesh(m, color=col, opacity=op, smooth_shading=True, ambient=0.3) if m is not None else None
    pr = load("predicted", "vastus_lateralis")
    if pr is not None: p.add_mesh(pr, color="#2f6db5", style="wireframe", opacity=0.18, line_width=0.5)
    cam(p, 60, 8, 1.55); shot(p, "panel_b_anatomy.png")


def panel_functional():
    wp = json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))["path_points"]
    z = np.load(W / "fem/vl/vl_sim.npz")
    p = pv.Plotter(off_screen=True, window_size=(900, 1500)); p.set_background(BG)
    for sid in ["pelvis", "femur", "patella", "tibia", "fibula"]:
        m = load("reference", sid); p.add_mesh(m, color="#e8dcc4", opacity=0.75, smooth_shading=True, ambient=0.3) if m is not None else None
    vl = pv.PolyData(z["surf_V_g"], np.c_[np.full(len(z["surf_F"]), 3), z["surf_F"]].ravel()); p.add_mesh(vl, color="#d9534f", opacity=0.25)
    p.add_points(z["surf_V_g"][z["prox_surf"]], color="#2f6db5", point_size=10, render_points_as_spheres=True)
    p.add_points(z["surf_V_g"][z["dist_surf"]], color="#e08a1a", point_size=10, render_points_as_spheres=True)
    for mus, c in [("vaslat_r", "#8b0000"), ("recfem_r", "#5b2a86"), ("vasmed_r", "#1f6f3f"), ("bflh_r", "#20508a"), ("gaslat_r", "#6b4a20")]:
        pts = np.array([(np.array(q["lps_tps_mm"]) - O) @ M_LPS2G.T / 1000 for q in wp if q["muscle"] == mus])
        if len(pts) > 1:
            p.add_mesh(pv.lines_from_points(pts), color=c, line_width=6); p.add_points(pts, color=c, point_size=14, render_points_as_spheres=True)
    hjc = (np.array(reg["image_landmarks_lps_mm"]["hjc"]) - O) @ M_LPS2G.T / 1000
    p.add_mesh(pv.Sphere(radius=reg["independent_checks"]["hip_joint_centre"]["radius_mm"] / 1000, center=hjc), color="#20b2aa", opacity=0.6)
    cam(p, 70, 8, 1.6); shot(p, "panel_c_functional.png")


def panel_motion():
    mo = json.load(open(WEB / "motion/opencap_squats.json")); surf = json.load(open(WEB / "deformation/vl_surface.json"))
    V0 = np.array(surf["V0_femur_frame"]); F = np.array(surf["F"]); Tf_ref = T34(surf["femur_ref_pose"])
    q = np.fromfile(WEB / mo["vl"]["bin"], dtype=np.int16).reshape(mo["vl"]["n_frames"], -1, 3)
    knee = np.array(mo["q"]["knee_angle_r"]); kmax = int(np.argmax(knee))
    p = pv.Plotter(off_screen=True, window_size=(1100, 1500)); p.set_background(BG)
    bones = {b: load("reference", b) for b in ["pelvis", "femur", "patella", "tibia", "fibula", "talus", "calcaneus", "navicular", "cuboid", "phalanges"]}
    for k, (fi, op) in enumerate([(0, 0.22), (kmax // 2, 0.45), (kmax, 1.0)]):
        for b, m in bones.items():
            if m is None: continue
            D = T34(mo["deltas"][mo["body_of_structure"][b]][fi]); mm = m.copy(); mm.points = mm.points @ D[:3, :3].T + D[:3, 3]
            p.add_mesh(mm, color="#e8dcc4", opacity=op, smooth_shading=True, ambient=0.3)
        Df = T34(mo["deltas"]["femur_r"][fi]) @ Tf_ref
        Vg = (V0 + q[min(fi // mo["vl"]["frame_step"], len(q) - 1)] * mo["vl"]["scale"]) @ Df[:3, :3].T + Df[:3, 3]
        p.add_mesh(pv.PolyData(Vg, np.c_[np.full(len(F), 3), F].ravel()), color="#d9534f", opacity=op, smooth_shading=True, ambient=0.3)
    cam(p, 90, 5, 1.3); shot(p, "panel_d_motion.png")


def panel_emg():
    e = json.load(open(WEB / "signals/emg_uci_n1_seated.json"))
    t = np.array(e["time"]); ch = e["channels"]["VM"]; tr = np.arange(len(ch["bandpass_mV_250hz"])) * 0.004
    fig, ax = plt.subplots(3, 1, figsize=(4.2, 4.2), dpi=220, sharex=True)
    ax[0].plot(t, e["knee_deg"], c="#333", lw=1.2); ax[0].set_ylabel("knee (°)", fontsize=7)
    ax[1].plot(tr, ch["bandpass_mV_250hz"], c="#888", lw=0.35); ax[1].set_ylabel("sEMG (mV)", fontsize=7)
    ax[2].plot(t, ch["excitation_50hz"], c="#c9a0a0", lw=0.9); ax[2].plot(t, ch["activation_50hz"], c="#2e8b57", lw=1.4); ax[2].set_ylabel("e, a", fontsize=7)
    ax[2].set_xlabel("time (s)", fontsize=7)
    for a in ax:
        a.tick_params(labelsize=6); a.spines[["top", "right"]].set_visible(False); a.patch.set_alpha(0)
    fig.patch.set_alpha(0); fig.tight_layout(pad=0.4); fig.savefig(OUT / "panel_e_emg.png", transparent=True); plt.close(fig)


def panel_fem():
    lab = json.load(open(WEB / "deformation/deform_lab.json")); surf = json.load(open(WEB / "deformation/vl_surface.json"))
    V0 = np.array(surf["V0_femur_frame"]); F = np.array(surf["F"])
    fem = np.fromfile(WEB / lab["fem"]["bin"], dtype=np.float32).reshape(len(lab["fem"]["states"]), -1, 3)
    st = max((s for s in lab["fem"]["states"] if s["knee_deg"] == 0), key=lambda s: s["activation"])
    V = fem[st["index"]]; m = pv.PolyData(V, np.c_[np.full(len(F), 3), F].ravel()); m["d"] = np.linalg.norm(V - V0, axis=1) * 1000
    p = pv.Plotter(off_screen=True, window_size=(800, 1500)); p.set_background(BG)
    p.add_mesh(pv.PolyData(V0, np.c_[np.full(len(F), 3), F].ravel()), color="#999999", opacity=0.18)
    p.add_mesh(m, scalars="d", cmap="viridis", clim=[0, 50], smooth_shading=True, show_scalar_bar=False, ambient=0.25)
    cam(p, 90, 5, 1.35); shot(p, "panel_f_fem.png")
    return st


def composite(st):
    seg = json.load(open(ROOT / "results/metrics/segmentation_summary.json"))["summary"]["w"]
    hjc = reg["independent_checks"]["hip_joint_centre"]["err_femur_registration_mm"]
    panels = [("panel_a_mri.png", "a  MRI + reference\n    segmentation", "observed", "MRI subject\n(UM dataset, CC0)", None),
              ("panel_b_anatomy.png", "b  Individual\n    3-D anatomy", "inferred", "automatic (blue) vs\nreference meshes", f"✓ validated: Dice {seg['dice_mean']:.3f}\n   vs expert labels"),
              ("panel_c_functional.png", "c  Personalized\n    functional model", "inferred", "TPS-warped OpenSim\npaths on MRI bones", f"✓ validated: joint centres\n   vs image landmarks"),
              ("panel_d_motion.png", "d  Video-derived squat\n    (transferred)", "observed", "DIFFERENT subject\n(OpenCap)", None),
              ("panel_e_emg.png", "e  sEMG → excitation\n    → activation", "observed", "DIFFERENT subject\n(UCI dataset)", None),
              ("panel_f_fem.png", f"f  FEM muscle state\n    a = {st['activation']}", "simulated", f"{st['metrics']['tendon_force_N']:.0f} N, ΔV {st['metrics']['volume_change_rel']*100:.2f} %\nnot validated in vivo", None)]
    fig = plt.figure(figsize=(18, 7.2), dpi=300)
    for i, (f, title, role, sub, val) in enumerate(panels):
        x0 = 0.01 + i * (0.98 / 6)
        ax = fig.add_axes([x0 + 0.004, 0.20, 0.98 / 6 - 0.012, 0.62]); im = plt.imread(OUT / f)
        ax.imshow(im); ax.axis("off")
        fig.patches.append(FancyBboxPatch((x0, 0.06), 0.98 / 6 - 0.004, 0.88, boxstyle="round,pad=0,rounding_size=0.004", transform=fig.transFigure,
                                          fill=False, ec=ROLE[role], lw=2.2))
        fig.text(x0 + 0.006, 0.925, title, fontsize=10, weight="bold", color="#222", va="top", linespacing=1.15)
        fig.text(x0 + 0.006, 0.175, f"{role.upper()}\n{sub}", fontsize=8.2, color=ROLE[role], va="top", linespacing=1.2)
        if val: fig.text(x0 + 0.006, 0.105, val, fontsize=8.2, color=ROLE["validated"], va="top", weight="bold", linespacing=1.2)
    fig.text(0.01, 0.015, "MIM-DT V1.0 (training-free prototype). Anatomy, motion and EMG come from three different people — panels d, e are cross-subject transfers. "
             "Validated against independent data: segmentation (b) and joint-centre landmarks (c). Deformation (f) is numerically verified, not validated in vivo.",
             fontsize=8.5, color="#444")
    fig.savefig(FIG / "teaser_composite.png", dpi=300, facecolor="white"); plt.close(fig)
    import shutil; shutil.copy(FIG / "teaser_composite.png", OUT / "teaser_composite.png")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for f in [panel_mri, panel_anatomy, panel_functional, panel_motion, panel_emg]:
        f(); print("ok", f.__name__)
    st = panel_fem(); composite(st); print("ok composite")
