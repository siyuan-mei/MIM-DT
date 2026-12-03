"""P10 — Scientific figures from actual outputs (PyVista off-screen under xvfb-run + matplotlib).
Run:  xvfb-run -a python scripts/13_render_figures.py   (imaging container v2)"""
import json, os, glob
from pathlib import Path
import numpy as np
import pyvista as pv
import matplotlib.pyplot as plt

from mimdt import ROOT
from mimdt.anatomy import load_mapping, structures

pv.OFF_SCREEN = True
W = Path(os.environ["MIMDT_WORK"]); FIG = ROOT / "results/figures"; WEB = ROOT / "web/public/demo-data"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
reg = json.load(open(ROOT / "results/personalization/registration.json"))
O = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
anat = json.load(open(WEB / "anatomy/anatomy.json")); COL = {s["id"]: s["color"] for s in anat["structures"]}


def load(rep, sid):
    p = W / "meshes" / rep / f"{sid}.vtp"
    if not p.exists(): return None
    m = pv.read(str(p)); m.points = (m.points - O) @ M_LPS2G.T / 1000.0
    return m


def plotter(shape=(1, 1), size=(1600, 1200)):
    p = pv.Plotter(off_screen=True, shape=shape, window_size=size, border=False); p.set_background("white"); return p


def view(p, azim, elev=10, zoom=1.0):
    """Ground frame: x anterior, y superior, z right. azim=0 -> seen from anterior, 90 -> from the right side."""
    p.reset_camera()
    b = np.array(p.bounds).reshape(3, 2); c = b.mean(1); r = np.linalg.norm(b[:, 1] - b[:, 0])
    a, e = np.radians(azim), np.radians(elev)
    d = np.array([np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)])
    p.camera.focal_point = c; p.camera.position = c + 2.2 * r * d; p.camera.up = (0, 1, 0)
    p.reset_camera(); p.camera.zoom(zoom)


def anatomy_overview():
    structs = structures(load_mapping())
    p = plotter((1, 3), (2100, 1500))
    for k, (az, title, op) in enumerate([(0, "anterior", 1.0), (90, "lateral (right)", 1.0), (0, "anterior — muscles transparent", 0.25)]):
        p.subplot(0, k)
        for s in structs:
            m = load("reference", s.canonical_id)
            if m is None or s.tissue in ("cartilage", "meniscus"): continue
            o = 1.0 if s.tissue in ("bone", "tendon", "ligament") or s.canonical_id == "vastus_lateralis" else op
            p.add_mesh(m, color=COL.get(s.canonical_id, "#999"), opacity=o, smooth_shading=True, ambient=0.3)
        p.add_text(title, font_size=12, color="black"); view(p, az, 5, 2.3)
    p.screenshot(str(FIG / "render_anatomy.png")); p.close()


def predicted_vs_reference():
    ids = ["femur", "patella", "vastus_lateralis", "vastus_medialis", "vastus_intermedius", "rectus_femoris", "tibia", "fibula"]
    p = plotter((1, 2), (1600, 1300))
    for k, rep in enumerate(["reference", "predicted"]):
        p.subplot(0, k)
        for sid in ids:
            m = load(rep, sid)
            if m is not None: p.add_mesh(m, color=COL.get(sid, "#999"), smooth_shading=True, ambient=0.3, opacity=1.0 if sid in ("femur", "patella", "tibia", "fibula") else 0.85)
        p.add_text("published reference labels → MIM-DT meshes" if k == 0 else "MuscleMap v1.4 (fully automatic)", font_size=11, color="black")
        view(p, 60, 5, 1.6)
    p.screenshot(str(FIG / "render_predicted_vs_reference.png")); p.close()


def functional():
    wp = json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))["path_points"]
    z = np.load(W / "fem/vl/vl_sim.npz")
    p = plotter((1, 1), (1300, 1500))
    for sid, op in [("pelvis", 0.6), ("femur", 0.6), ("patella", 0.9), ("tibia", 0.6), ("fibula", 0.6), ("quadriceps_tendon", 0.9), ("patellar_ligament", 0.9)]:
        m = load("reference", sid)
        if m is not None: p.add_mesh(m, color=COL.get(sid, "#ddd"), opacity=op, smooth_shading=True, ambient=0.3)
    vl = pv.PolyData(z["surf_V_g"], np.c_[np.full(len(z["surf_F"]), 3), z["surf_F"]].ravel())
    p.add_mesh(vl, color="#d9534f", opacity=0.35)
    p.add_points(z["surf_V_g"][z["prox_surf"]], color="#2a5fd6", point_size=9, render_points_as_spheres=True)
    p.add_points(z["surf_V_g"][z["dist_surf"]], color="#f08c1a", point_size=9, render_points_as_spheres=True)
    for mus, c in [("vaslat_r", "#8b0000"), ("vasmed_r", "#1f6f3f"), ("recfem_r", "#5b2a86")]:
        pts = np.array([(np.array(q["lps_tps_mm"]) - O) @ M_LPS2G.T / 1000 for q in wp if q["muscle"] == mus])
        if len(pts) > 1:
            p.add_mesh(pv.lines_from_points(pts), color=c, line_width=5); p.add_points(pts, color=c, point_size=14, render_points_as_spheres=True)
    hjc = (np.array(reg["image_landmarks_lps_mm"]["hjc"]) - O) @ M_LPS2G.T / 1000
    p.add_mesh(pv.Sphere(radius=reg["independent_checks"]["hip_joint_centre"]["radius_mm"] / 1000, center=hjc), color="#20b2aa", opacity=0.5)
    p.add_text("Functional anatomy: TPS-warped OpenSim paths (VL red, VM green, RF purple),\nVL contact-based attachment candidates (blue femoral, orange tendon/patella),\nfemoral-head sphere fit (teal)", font_size=10, color="black")
    view(p, 70, 10, 1.15)
    p.screenshot(str(FIG / "render_functional_anatomy.png")); p.close()


def motion_and_deformation():
    mo = json.load(open(WEB / "motion/opencap_squats.json")); surf = json.load(open(WEB / "deformation/vl_surface.json"))
    V0 = np.array(surf["V0_femur_frame"]); F = np.array(surf["F"]); Tf_ref = T34(surf["femur_ref_pose"])
    q = np.fromfile(WEB / mo["vl"]["bin"], dtype=np.int16).reshape(mo["vl"]["n_frames"], -1, 3)
    knee = np.array(mo["q"]["knee_angle_r"]); frames = [0, int(np.argmax(knee) * 0.5), int(np.argmax(knee))]
    bones = ["pelvis", "femur", "patella", "tibia", "fibula", "talus", "calcaneus", "navicular", "cuboid", "phalanges"]
    meshes = {b: load("reference", b) for b in bones}
    p = plotter((1, 3), (2100, 1400))
    for k, fi in enumerate(frames):
        p.subplot(0, k)
        for b, m in meshes.items():
            if m is None: continue
            D = T34(mo["deltas"][mo["body_of_structure"][b]][fi]); mm = m.copy(); mm.points = mm.points @ D[:3, :3].T + D[:3, 3]
            p.add_mesh(mm, color="#e8dcc4", smooth_shading=True, ambient=0.3)
        Df = T34(mo["deltas"]["femur_r"][fi]) @ Tf_ref
        Vf = V0 + q[min(fi // mo["vl"]["frame_step"], len(q) - 1)] * mo["vl"]["scale"]
        Vg = Vf @ Df[:3, :3].T + Df[:3, 3]
        p.add_mesh(pv.PolyData(Vg, np.c_[np.full(len(F), 3), F].ravel()), color="#d9534f", smooth_shading=True, ambient=0.3)
        p.add_text(f"t={mo['time'][fi]:.2f}s  knee {knee[fi]:.0f}°", font_size=12, color="black"); view(p, 90, 5, 1.8)
    p.add_text("Cross-subject transfer: OpenCap squat (other person) → MRI subject; VL = Model A", position="lower_left", font_size=10, color="black")
    p.screenshot(str(FIG / "render_motion.png")); p.close()
    # deformation states
    lab = json.load(open(WEB / "deformation/deform_lab.json"))
    fem = np.fromfile(WEB / lab["fem"]["bin"], dtype=np.float32).reshape(len(lab["fem"]["states"]), -1, 3)
    geo = V0[None] + np.fromfile(WEB / lab["geometric"]["bin"], dtype=np.int16).reshape(len(lab["geometric"]["knee_deg"]), -1, 3) * lab["geometric"]["scale"]
    poly = lambda V: pv.PolyData(V, np.c_[np.full(len(F), 3), F].ravel())
    panels = []
    for kd in (40, 90):
        gi = lab["geometric"]["knee_deg"].index(kd); panels.append((f"Model A geometric, knee {kd}°", geo[gi]))
        st = next((s for s in lab["fem"]["states"] if s["knee_deg"] == kd and s["activation"] == 0), None)
        if st: panels.append((f"Model B FEM passive, knee {kd}°", fem[st["index"]]))
    for a in (0.3, 0.75):
        st = next((s for s in lab["fem"]["states"] if s["knee_deg"] == 0 and abs(s["activation"] - a) < 1e-6), None)
        if st: panels.append((f"Model B FEM, knee 0°, activation {a}", fem[st["index"]]))
    p = plotter((1, len(panels)), (360 * len(panels), 1100))
    for k, (title, V) in enumerate(panels):
        p.subplot(0, k); m = poly(V); m["displacement_mm"] = np.linalg.norm(V - V0, axis=1) * 1000
        p.add_mesh(poly(V0), color="#bbbbbb", opacity=0.15)
        p.add_mesh(m, scalars="displacement_mm", cmap="viridis", clim=[0, 60], smooth_shading=True, ambient=0.3, show_scalar_bar=(k == len(panels) - 1))
        p.add_text(title, font_size=8, color="black"); view(p, 90, 5, 1.3)
    p.screenshot(str(FIG / "render_deformation.png")); p.close()


def plots():
    fem = json.load(open(ROOT / "results/deformation/fem_summary.json")); geo = json.load(open(ROOT / "results/deformation/geometric_model.json"))
    osr = json.load(open(ROOT / "results/motion/opensim_report.json"))
    st = fem["states"]; act = sorted([s for s in st if s["knee_deg"] == 0], key=lambda s: s["activation"])
    pas = sorted([s for s in st if s["activation"] == 0 and s["knee_deg"] > 0], key=lambda s: s["knee_deg"])
    a02 = sorted([s for s in st if abs(s["activation"] - 0.2) < 1e-9 and s["knee_deg"] > 0], key=lambda s: s["knee_deg"])
    fig, ax = plt.subplots(1, 4, figsize=(17, 4))
    A = [s["activation"] for s in act]
    ax[0].plot(A, [s["metrics"]["tendon_force_N"] for s in act], "o-", c="#a8433a"); ax[0].set_xlabel("activation a"); ax[0].set_ylabel("tendon force (N)")
    ax[0].set_title("FEM, knee 0°: force vs activation")
    a2 = ax[0].twinx(); a2.plot(A, [s["metrics"]["max_node_disp_mm"] for s in act], "s--", c="#2f5d8c"); a2.set_ylabel("max displacement (mm)", color="#2f5d8c")
    ax[1].plot(A, [s["metrics"]["volume_change_rel"] * 100 for s in act], "o-", c="k"); ax[1].set_xlabel("activation a"); ax[1].set_ylabel("volume change (%)")
    ax[1].set_title("near-incompressibility (κ = 10⁷ Pa)")
    ax[2].plot([s["knee_deg"] for s in pas], [s["metrics"]["tendon_force_N"] for s in pas], "o-", label="FEM passive")
    ax[2].plot([s["knee_deg"] for s in a02], [s["metrics"]["tendon_force_N"] for s in a02], "s-", label="FEM a = 0.2")
    ax[2].set_xlabel("knee flexion (°)"); ax[2].set_ylabel("tendon force (N)"); ax[2].legend(); ax[2].set_title("pose-dependent force")
    ks = [m["knee_deg"] for m in geo["knee_sweep"]]
    ax[3].plot(ks, [m["volume_rel_err_lbs_only"] * 100 for m in geo["knee_sweep"]], label="Model A, skinning only: volume error (%)")
    ax[3].plot(ks, [m["volume_rel_err"] * 100 for m in geo["knee_sweep"]], label="Model A, with volume constraint (%)")
    comp = fem["geometry_vs_fem"]; ax3 = ax[3].twinx(); ax3.plot([c["knee_deg"] for c in comp], [c["rms_mm"] for c in comp], "o", c="#a8433a", label="|A−B| RMS (mm)")
    ax3.set_ylabel("|A−B| RMS (mm)", color="#a8433a"); ax[3].set_xlabel("knee flexion (°)"); ax[3].legend(fontsize=7, loc="upper left"); ax[3].set_title("geometric model and A–B difference")
    fig.tight_layout(); fig.savefig(FIG / "fem_and_geometric_metrics.png", dpi=120); plt.close(fig)
    c = osr["vl_mtu_curves"]
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
    ax[0].plot(c["knee_deg"], np.array(c["personalized"]) * 1000, label="MRI-personalized (TPS)"); ax[0].plot(c["knee_deg"], np.array(c["generic_scaled"]) * 1000, "--", label="generic, scaled")
    ax[0].set_xlabel("knee flexion (°)"); ax[0].set_ylabel("VL musculotendon length (mm)"); ax[0].legend()
    ax[1].plot(c["knee_deg"], -np.array(c["personalized_moment_arm_m"]) * 1000); ax[1].set_xlabel("knee flexion (°)"); ax[1].set_ylabel("VL knee extension moment arm (mm)")
    fig.tight_layout(); fig.savefig(FIG / "opensim_vl_mtu_moment_arm.png", dpi=120); plt.close(fig)


if __name__ == "__main__":
    for f in [plots, anatomy_overview, predicted_vs_reference, functional, motion_and_deformation]:
        try:
            f(); print("ok", f.__name__)
        except Exception as e:
            import traceback; traceback.print_exc(); print("FAILED", f.__name__, e)
    import shutil
    (WEB / "figures").mkdir(exist_ok=True)
    for fig in glob.glob(str(FIG / "*.png")):
        if "FAILED" not in fig: shutil.copy(fig, WEB / "figures" / Path(fig).name)
