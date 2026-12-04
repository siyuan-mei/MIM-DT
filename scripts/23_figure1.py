"""V4 Figure 1 — the controlled comparison (activation on vs off at identical knee trajectory), from deployed solver frames.

Inputs (all public web assets, so the figure is reproducible from the repository alone):
  web/public/demo-data/clips/uci_cycle_{active,passive}.json + _vl.bin   paired M3 solver surface frames (femur frame)
  web/public/demo-data/deformation/vl_surface.json                      rest mesh, triangles, femur reference pose
  web/public/demo-data/anatomy/reference.glb                           reference-derived (expert-label) bone/muscle meshes
  results/deformation/paired_anchor.json                               per-frame rigid-aligned RMS (scripts/22)
Outputs
  web/public/demo-data/figure1/{locator,active,passive,diff}.webp      text-free panels (labels are bilingual HTML)
  web/public/demo-data/figure1/figure1.json                            camera/light/frame spec, mm/px, section contours, trace
  $FIG1_FRAMES/frame_XXX.png (optional, --video)                       side-by-side paired frames for the video encoder
Camera: orthographic (true magnification, identical for active/passive/diff), femur-fixed frame (OpenSim femur: x anterior,
y proximal, z lateral). The view direction is chosen against the data: among lateral-hemisphere directions, the one that
maximizes the silhouette XOR area between the two VL surfaces at the shown frame. Smooth shading only interpolates normals;
vertex positions are the decoded solver positions (no smoothing, no exaggeration).
Run (imaging-v2 container): xvfb-run -a python scripts/23_figure1.py [--video]"""
import json, os, sys, time
from pathlib import Path
import numpy as np
import trimesh
import pyvista as pv
from PIL import Image, ImageDraw, ImageFont
from matplotlib import cm
from matplotlib.path import Path as MPath

pv.OFF_SCREEN = True
ROOT = Path(__file__).resolve().parents[1]; D = ROOT / "web/public/demo-data"; OUT = Path(os.environ.get("FIG1_OUT", D / "figure1")); OUT.mkdir(exist_ok=True)   # FIG1_OUT: re-render without touching the published panels
T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
BONE, VLC, EDGE = "#e7e0d1", "#b3473e", "#5b2019"
W_PX, H_PX = 560, 1160                     # portrait panels (the VL is ~36 cm long, ~15 cm wide)
CMAP, DMAX_MM = "viridis", 50.0            # fixed difference range (native femur frame), labelled on the page
T0 = time.time()

surf = json.load(open(D / "deformation/vl_surface.json")); V0 = np.array(surf["V0_femur_frame"], float); F = np.array(surf["F"], int)
TF = T34(np.array(surf["femur_ref_pose"]).ravel()); TFI = np.linalg.inv(TF)
anchor = json.load(open(ROOT / "results/deformation/paired_anchor.json")); K = anchor["peak"]["frame"]
def clip(cid):
    c = json.load(open(D / f"clips/{cid}.json")); n = c["vl"]["n_frames"]
    q = np.fromfile(D / c["vl"]["bin"], np.int16).reshape(n, len(V0), 3)
    return c, V0[None] + q.astype(float) * c["vl"]["scale_m"]
ca, A = clip("uci_cycle_active"); cp, P = clip("uci_cycle_passive")
assert ca["knee_deg"] == cp["knee_deg"] and ca["bones"] == cp["bones"]
scene = trimesh.load(D / "anatomy/reference.glb")
# reference pose in the ground frame = node transform (body pose) applied to the stored mesh, exactly like three.js matrixWorld
G = {n: scene.geometry[scene.graph[n][1]].copy().apply_transform(scene.graph[n][0]) for n in scene.graph.nodes_geometry}
BODY = {"femur": "femur_r", "patella": "patella_r", "tibia": "tibia_r", "fibula": "tibia_r", "vastus_intermedius": "femur_r",
        "pelvis": "pelvis"}

def ff(name, k):
    """reference mesh of a structure, carried rigidly by its body, expressed in the femur frame at frame k (m)."""
    Db = T34(ca["bones"][BODY[name]][k]); Df = T34(ca["bones"]["femur_r"][k]); M = TFI @ np.linalg.inv(Df) @ Db
    v = np.asarray(G[name].vertices, float); return v @ M[:3, :3].T + M[:3, 3], np.asarray(G[name].faces)
def world(name, k):
    Db = T34(ca["bones"][BODY.get(name, "femur_r")][k]); v = np.asarray(G[name].vertices, float); return v @ Db[:3, :3].T + Db[:3, 3], np.asarray(G[name].faces)
def poly(v, f): return pv.PolyData(v, np.hstack([np.full((len(f), 1), 3), f]).astype(np.int64))

# ---------------------------------------------------------------- view selection against the data
def basis(d, up=np.array([0, 1.0, 0])):
    d = d / np.linalg.norm(d); r = np.cross(up, d); r /= np.linalg.norm(r); u = np.cross(d, r); return r, u, d
def mask(V, r, u, lo, s, n=220):
    """rasterized orthographic silhouette of the VL surface (triangle fill) on an n x n grid."""
    X = np.c_[(V @ r - lo[0]) / s * n, (V @ u - lo[1]) / s * n]; m = np.zeros((n, n), bool)
    yy, xx = np.mgrid[0:n, 0:n]; pts = np.c_[xx.ravel() + .5, yy.ravel() + .5]
    for tri in F:
        t = X[tri]; x0, y0 = np.floor(t.min(0)).astype(int); x1, y1 = np.ceil(t.max(0)).astype(int)
        if x1 <= x0 or y1 <= y0: continue
        sub = (pts[:, 0] >= x0) & (pts[:, 0] < x1) & (pts[:, 1] >= y0) & (pts[:, 1] < y1)
        if not sub.any(): continue
        m.ravel()[sub] |= MPath(t).contains_points(pts[sub])
    return m
cands = []
for az in np.radians(np.arange(-60, 61, 15)):          # azimuth about the femur long axis, 0 = pure lateral (+z)
    for el in np.radians([-15, 0, 15]):
        d = np.array([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)]); cands.append(d)
best = None; scores = []
for d in cands:
    r, u, _ = basis(d); both = np.vstack([A[K], P[K]]); lo = np.array([both @ r, both @ u]).min(1); s = np.ptp(np.array([both @ r, both @ u]), 1).max() * 1.02
    ma, mp = mask(A[K], r, u, lo, s), mask(P[K], r, u, lo, s); px = (s * 1e3 / 220) ** 2
    xor = float((ma ^ mp).sum() * px); scores.append(xor)
    if best is None or xor > best[0]: best = (xor, d)
VIEW = best[1] / np.linalg.norm(best[1]); R_, U_, D_ = basis(VIEW)

# ---------------------------------------------------------------- framing (identical for active / passive / diff)
fem_v, fem_f = ff("femur", K); pat_v, pat_f = ff("patella", K); tib_v, tib_f = ff("tibia", K); fib_v, fib_f = ff("fibula", K)
both = np.vstack([A[K], P[K], pat_v])
ys = V0[:, 1]; Y_SEC = float(ys.min() + 0.5 * np.ptp(ys))            # E20 "h50" mid-belly plane (femur frame y)
lo = np.array([both @ R_, both @ U_]).min(1); hi = np.array([both @ R_, both @ U_]).max(1)
cen2 = (lo + hi) / 2; half_h = max((hi[1] - lo[1]) / 2 * 1.07, (hi[0] - lo[0]) / 2 * 1.07 * H_PX / W_PX)
center3 = cen2[0] * R_ + cen2[1] * U_ + (both @ D_).mean() * D_
MM_PER_PX = 2 * half_h * 1e3 / H_PX

def light_rig(pl):
    pl.remove_all_lights()
    key = pv.Light(light_type="camera light", intensity=0.85); key.position = (0.6, 0.9, 1.0); key.focal_point = (0, 0, 0)
    fill = pv.Light(light_type="camera light", intensity=0.35); fill.position = (-1.0, -0.2, 0.8); fill.focal_point = (0, 0, 0)
    head = pv.Light(light_type="headlight", intensity=0.18)
    for l in (key, fill, head): pl.add_light(l)
def set_cam(pl, center, d, half):
    pl.camera.focal_point = center; pl.camera.position = center + d * 2.0; pl.camera.up = (0, 1, 0)
    pl.enable_parallel_projection(); pl.camera.parallel_scale = half; pl.camera.clipping_range = (0.5, 4.0)
def plotter():
    pl = pv.Plotter(off_screen=True, window_size=(W_PX, H_PX), lighting="none"); pl.set_background("white"); light_rig(pl); return pl
def add_bones(pl, k):
    for nm in ("femur", "patella", "tibia", "fibula"):
        v, f = ff(nm, k); m = poly(v, f)
        pl.add_mesh(m, color=BONE, smooth_shading=True, ambient=0.28, diffuse=0.72, specular=0.0, silhouette=dict(color="#9c968a", line_width=1.2))
def add_plane_line(pl, k):
    """thin marker of the declared section plane y = Y_SEC through the VL (same on every matched panel)."""
    tm = trimesh.Trimesh(A[k], F, process=False); sec = tm.section(plane_origin=[0, Y_SEC, 0], plane_normal=[0, 1, 0])
    ext = np.vstack([A[k][:, [0, 2]], P[k][:, [0, 2]]]); x0, x1 = ext[:, 0].min() - .01, ext[:, 0].max() + .01; z = ext[:, 1].max() + 0.004
    pl.add_mesh(pv.Line((x0, Y_SEC, z), (x1, Y_SEC, z)), color="#222222", line_width=1.6)
def shot(pl, name):
    img = pl.screenshot(None, return_img=True, transparent_background=False); pl.close(); im = Image.fromarray(img).convert("RGB"); return im
def scalebar(im, mm=20, color=(30, 30, 30), mm_per_px=None):
    d = ImageDraw.Draw(im); L = mm / (mm_per_px or MM_PER_PX); x0, y0 = 24, im.height - 34
    d.rectangle([x0, y0, x0 + L, y0 + 5], fill=color)
    try: fnt = ImageFont.truetype("DejaVuSans.ttf", 22)
    except Exception: fnt = ImageFont.load_default()
    d.text((x0, y0 - 28), f"{mm} mm", fill=color, font=fnt); return im

def render_vl(k, V, colors=None, plane=True):
    pl = plotter(); add_bones(pl, k)
    m = poly(V, F)
    if colors is None: pl.add_mesh(m, color=VLC, smooth_shading=True, ambient=0.22, diffuse=0.78, specular=0.12, specular_power=18, silhouette=dict(color=EDGE, line_width=2.0))
    else:
        m.point_data["d"] = colors; pl.add_mesh(m, scalars="d", cmap=CMAP, clim=[0, DMAX_MM], show_scalar_bar=False, smooth_shading=True, ambient=0.3, diffuse=0.7, specular=0.05, silhouette=dict(color="#222222", line_width=1.6))
    if plane: add_plane_line(pl, k)
    set_cam(pl, center3, VIEW, half_h); return shot(pl, "")

panels = {}
panels["active"] = render_vl(K, A[K])          # scale bars are drawn by the page from camera.mm_per_px (exact at any size)
panels["passive"] = render_vl(K, P[K])
dn = np.linalg.norm(A[K] - P[K], axis=1) * 1e3
panels["diff"] = render_vl(K, A[K], colors=dn)

# ---------------------------------------------------------------- locator: thigh + knee in the true (seated) posture, ground frame
LW, LH = 900, 470                                   # landscape: in the seated trial the thigh is horizontal
pl = pv.Plotter(off_screen=True, window_size=(LW, LH), lighting="none"); pl.set_background("white"); light_rig(pl)
Df = T34(ca["bones"]["femur_r"][K]); Mvl = Df @ TF; Aw = A[K] @ Mvl[:3, :3].T + Mvl[:3, 3]
BPOSE = json.load(open(D / "anatomy/anatomy.json"))["body_to_ground_mri_pose"]
def origin(body, k):  # body origin in the ground frame at frame k: Δ_b(k) applied to the reference-pose origin
    return (T34(ca["bones"][body][k]) @ np.array(BPOSE[body])[:, 3])[:3]
knee_w = origin("tibia_r", K)                         # tibia body origin = knee joint centre of the OpenSim model
pts = [Aw]
for nm in ("pelvis", "femur", "patella", "tibia", "fibula"):
    v, f = world(nm, K)
    if nm in ("tibia", "fibula"):                    # proximal shank only (nearby bony landmarks, no foot)
        keep = np.linalg.norm(v - knee_w, axis=1) < 0.16; fk = f[keep[f].all(1)]
        idx = np.unique(fk); remap = -np.ones(len(v), int); remap[idx] = np.arange(len(idx)); v, f = v[idx], remap[fk]
    pl.add_mesh(poly(v, f), color=BONE, smooth_shading=True, ambient=0.3, diffuse=0.7, specular=0.0, silhouette=dict(color="#a8a296", line_width=1.0)); pts.append(v)
pl.add_mesh(poly(Aw, F), color=VLC, smooth_shading=True, ambient=0.25, diffuse=0.75, specular=0.1, silhouette=dict(color=EDGE, line_width=1.5))
sel = np.vstack(pts)
LVIEW = np.array([0.25, 0.08, 1.0]); LVIEW /= np.linalg.norm(LVIEW); r, u, _ = basis(LVIEW)
lo_l = np.array([sel @ r, sel @ u]).min(1); hi_l = np.array([sel @ r, sel @ u]).max(1); c2 = (lo_l + hi_l) / 2
half_l = max((hi_l[1] - lo_l[1]) / 2 * 1.08, (hi_l[0] - lo_l[0]) / 2 * 1.06 * LH / LW)
cl = c2[0] * r + c2[1] * u + (sel @ LVIEW).mean() * LVIEW
set_cam(pl, cl, LVIEW, half_l); loc = shot(pl, ""); MMPX_L = 2 * half_l * 1e3 / LH
panels["locator"] = loc
# knee landmark (femur-frame origin of the tibia body ~ knee joint centre) projected to locator pixels
def to_px(p, c, rr, uu, half, w=W_PX, h=H_PX):
    return [round(float(w / 2 + ((p - c) @ rr) / (2 * half) * h), 1), round(float(h / 2 - ((p - c) @ uu) / (2 * half) * h), 1)]
knee_px = to_px(knee_w, cl, r, u, half_l, LW, LH); hip_px = to_px(origin("femur_r", K), cl, r, u, half_l, LW, LH)
# matched-panel landmarks: patella centroid and the section line end (for HTML labels)
pat_px = to_px(pat_v.mean(0), center3, R_, U_, half_h)
sec_px = to_px(np.array([A[K][:, 0].mean(), Y_SEC, A[K][:, 2].max()]), center3, R_, U_, half_h)

for k, im in panels.items(): im.save(OUT / f"{k}.webp", "WEBP", quality=86, method=6)

# ---------------------------------------------------------------- cross-section at the declared plane (femur frame, mm)
def section(v, f, y=Y_SEC):
    sec = trimesh.Trimesh(v, f, process=False).section(plane_origin=[0, y, 0], plane_normal=[0, 1, 0])
    if sec is None: return []
    return [np.round(d[:, [0, 2]] * 1e3, 2).tolist() for d in sec.discrete if len(d) > 3]
def area_cm2(loops): return float(sum(abs(0.5 * np.sum(np.array(L)[:-1, 0] * np.array(L)[1:, 1] - np.array(L)[1:, 0] * np.array(L)[:-1, 1])) for L in loops)) / 100
def thickness_mm(loops):
    from scipy.spatial import ConvexHull
    pts = np.vstack(loops); h = pts[ConvexHull(pts).vertices]; best = np.inf
    for i in range(len(h)):
        e = h[(i + 1) % len(h)] - h[i]; n = np.array([-e[1], e[0]]) / (np.linalg.norm(e) + 1e-12); best = min(best, np.ptp(h @ n))
    return float(best)
vi_v, vi_f = ff("vastus_intermedius", K)
secs = {"active": section(A[K], F), "passive": section(P[K], F), "femur": section(fem_v, fem_f), "vi": section(vi_v, vi_f)}
csa = {k: round(area_cm2(secs[k]), 2) for k in ("active", "passive")}; thk = {k: round(thickness_mm(secs[k]), 1) for k in ("active", "passive")}

stops = [[round(i / 8, 3), "#%02x%02x%02x" % tuple(int(255 * c) for c in cm.get_cmap(CMAP)(i / 8)[:3])] for i in range(9)]
spec = {
    "what": "Figure 1: matched femur-fixed views of the simulated VL with recorded activation proxy vs activation set to zero, identical knee trajectory",
    "frame": K, "time_s": ca["time"][K], "knee_deg": ca["knee_deg"][K], "activation": ca["activation"][K],
    "run_active": ca["run"], "run_passive": cp["run"], "variant": ca["variant"],
    "rigid_aligned_rms_mm": anchor["peak"]["rms_mm"], "rms_source": "results/deformation/paired_anchor.json (scripts/22_paired_anchor.py)",
    "native_diff_mm": {"max": round(float(dn.max()), 1), "p95": round(float(np.percentile(dn, 95)), 1), "median": round(float(np.median(dn)), 1)},
    "camera": {"projection": "orthographic", "frame": "femur (x anterior, y proximal, z lateral), at the shown frame", "view_dir": np.round(VIEW, 4).tolist(),
               "up": [0, 1, 0], "center_m": np.round(center3, 5).tolist(), "parallel_half_height_m": round(half_h, 5), "image_px": [W_PX, H_PX],
               "mm_per_px": round(MM_PER_PX, 4), "selection": "max silhouette XOR area (active vs passive) over 27 lateral-hemisphere directions",
               "selection_xor_mm2": {"best": round(best[0], 1), "min": round(min(scores), 1), "median": round(float(np.median(scores)), 1)}},
    "locator": {"view_dir": np.round(LVIEW, 4).tolist(), "mm_per_px": round(MMPX_L, 4), "image_px": [LW, LH], "knee_px": knee_px, "hip_px": hip_px, "frame": "ground (OpenSim), at the shown frame"},
    "landmarks_px": {"patella": pat_px, "section": sec_px},
    "lights": "camera lights: key (0.6,0.9,1.0) 0.85, fill (-1,-0.2,0.8) 0.35, headlight 0.18; bone matte (specular 0), VL specular 0.12",
    "diff_map": {"quantity": "|x_active - x_passive| per corresponding vertex, native femur frame (no alignment)", "cmap": CMAP, "range_mm": [0, DMAX_MM], "stops": stops},
    "section": {"plane": "femur-frame y = const (E20 'h50' mid-belly level of the rest mesh)", "y_m": round(Y_SEC, 5), "axes": ["x anterior (mm)", "z lateral (mm)"],
                "contours_mm": secs, "csa_cm2": csa, "thickness_mm": thk,
                "note": "recomputed at this exact frame (26.6 deg, dynamic); not the static 25 deg E20 values"},
    "trace": {"time_s": ca["time"], "knee_deg": ca["knee_deg"], "activation": ca["activation"], "rms_mm": anchor["rms_mm_per_frame"]},
    "panels": {k: f"figure1/{k}.webp" for k in panels}, "render_s": round(time.time() - T0, 1),
    "reproduce": "xvfb-run -a python scripts/23_figure1.py --video  (imaging-v2); sbatch scripts/23_figure1_job.sh",
}
json.dump(spec, open(OUT / "figure1.json", "w"), separators=(",", ":"))
print(json.dumps({k: spec[k] for k in ("frame", "knee_deg", "activation", "rigid_aligned_rms_mm", "native_diff_mm")}), spec["camera"]["view_dir"], csa, thk, f"{time.time()-T0:.1f}s")

# ---------------------------------------------------------------- paired video frames (same camera, every solver frame)
if "--video" in sys.argv:
    FR = Path(os.environ.get("FIG1_FRAMES", "/tmp/fig1_frames")); FR.mkdir(parents=True, exist_ok=True); tv = time.time()
    VW, VH = 360, 746                                    # per side; even dimensions for H.264
    for k in range(len(A)):
        ims = []
        for V in (A[k], P[k]):
            pl = pv.Plotter(off_screen=True, window_size=(VW, VH), lighting="none"); pl.set_background("white"); light_rig(pl); add_bones(pl, k)
            pl.add_mesh(poly(V, F), color=VLC, smooth_shading=True, ambient=0.22, diffuse=0.78, specular=0.12, specular_power=18, silhouette=dict(color=EDGE, line_width=1.6))
            set_cam(pl, center3, VIEW, half_h); ims.append(scalebar(shot(pl, ""), mm_per_px=2 * half_h * 1e3 / VH))
        canvas = Image.new("RGB", (2 * VW + 8, VH), "white"); canvas.paste(ims[0], (0, 0)); canvas.paste(ims[1], (VW + 8, 0))
        dr = ImageDraw.Draw(canvas)
        try: fnt = ImageFont.truetype("DejaVuSans.ttf", 18)
        except Exception: fnt = ImageFont.load_default()
        dr.text((12, 10), f"a = {ca['activation'][k]:.2f}", fill=(140, 40, 30), font=fnt); dr.text((VW + 20, 10), "a = 0", fill=(60, 60, 60), font=fnt)
        # V5: no time/angle text burned in (it overlapped the left belly and contained the English word "knee"); the page shows t, frame,
        # θ and a for the displayed frame in a localized readout synchronized to the decoded frame
        canvas.save(FR / f"frame_{k:03d}.png")
        if k == K: canvas.save(OUT / "paired_poster.webp", "WEBP", quality=84)
    spec["video"] = {"file": "figure1/paired.mp4", "poster": "figure1/paired_poster.webp", "fps": 50, "frames": len(A), "size_px": [2 * VW + 8, VH],
                     "frames_render_s": round(time.time() - tv, 1), "note": "every solver output frame (0.02 s), same camera as the panels"}
    json.dump(spec, open(OUT / "figure1.json", "w"), separators=(",", ":")); print("video frames", len(A), f"{time.time()-tv:.1f}s")
