"""Homepage scientific media (HSMR-style project page): Figure 1 2x2 animated teaser + Figure 2 muscle-dynamics stills.

Everything is regenerated from EXISTING outputs (no segmentation, registration or FEM re-solve):
  $MIMDT_DATA/MIMDT_UM_5T6TZ7_v1.2/processed_v1/mri/t1_dixon_w.nii.gz           MRI (UM subject, CC0)
  $MIMDT_DATA/.../ref/ref_structures_layered.nii.gz (+ .json)                    expert reference labels (geometry source)
  $MIMDT_DATA/.../pred/w_dseg.nii.gz                                             MuscleMap v1.4 prediction (pred poster only)
  web/public/demo-data/mri/mri.json                                              website palette / structure index space
  web/public/demo-data/clips/uci_cycle_active.json + _vl.bin                     decoded FEM surface frames + bone transforms
  web/public/demo-data/deformation/vl_surface.json, anatomy/reference.glb        rest mesh, reference bone meshes
  web/public/demo-data/figure1/figure1.json                                      Figure 1 femur-frame view direction (reused)
  web/public/demo-data/signals/emg_uci_n1_seated.json                            UCI N1 EMG / knee / activation series
  results/fem_diag/promotion_gate.json                                           E25 gate (inadmissible frames, frame 42)
  results/deformation/fem_trajectory_inputs.json                                 cycle index range in the UCI trial
Reused code: slicing/orientation/crop rule/window/label index space = scripts/06b_export_mri_label_rasters.py
(build_volumes, make_plane = verbatim plane() of scripts/06, norm8 percentiles); clip decoding = scripts/22_paired_anchor.decode;
lights/camera/bone colour/VL colour/silhouettes = scripts/23_figure1.py (light_rig, set_cam, BONE, VLC, EDGE).

Stages (one documented command runs both: sbatch scripts/32_homepage_media_job.sh):
  render  (imaging-v2 SIF, xvfb-run -a python scripts/32_homepage_media.py render)
          frames -> $HM32_TMP (node-local $TMPDIR), posters, Figure 2 webp + figure2.json, $HM32_TMP/schedule.json
  encode  (playwright SIF: python3 stdlib + ffmpeg/ffprobe; python3 scripts/32_homepage_media.py encode)
          H.264 + VP9, bounded CRF ladder for the size target, ffprobe verification, figure1_media.json manifest
Outputs: web/public/media/figure1/{mri-input,mri-seg,knee-motion,muscle-closeup}.{mp4,webm} + *-poster.webp, mri-pred-poster.webp,
         figure1_media.json;  web/public/media/figure2/t1..t4.webp, figure2.json
"""
import json, os, sys, time, subprocess, shutil, importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / "web/public"; D = PUB / "demo-data"
MEDIA = Path(os.environ.get("HM32_OUT", PUB / "media"))          # HM32_OUT: render elsewhere without touching published media
OUT1, OUT2 = MEDIA / "figure1", MEDIA / "figure2"
TMP = Path(os.environ.get("HM32_TMP", Path(os.environ.get("TMPDIR", "/tmp")) / "hm32"))
PROC_REL = "MIMDT_UM_5T6TZ7_v1.2/processed_v1"
W, H = 800, 600                     # all panels 4:3, even dimensions
SS = 2                              # 3-D supersampling factor (render 1600x1200, Lanczos down to 800x600)
CLIP_ID = "uci_cycle_active"
SIM_FPS = 25                        # solver output dt = 0.02 s (50 Hz) -> 25 fps = 0.5x real time
HOLD_FRAMES = 12                    # 0.48 s hold of the last solver frame before the loop restarts
MRI_STRIDE = int(os.environ.get("HM32_MRI_STRIDE", 2))           # every 2nd acquired axial slice (2.31 mm), real slices only;
MRI_FPS = int(os.environ.get("HM32_MRI_FPS", 25))                # stride 1 @ 50 fps gave 0.9-1.2 MB (H.264 CRF 27) for the same 12.3 s
MRI_ALPHA, MRI_EDGE_ALPHA = 0.42, 0.95
BAR_MM_MRI, BAR_MM_3D = 50, 50
POSTER_SIM_FRAME = 42
VL_OPACITY_C = 0.60                 # panel C: VL as semi-transparent context over the femur
SIZE_TARGET = 400_000


def rel_pub(p):
    return str(Path(p).resolve().relative_to(PUB.resolve())) if str(Path(p).resolve()).startswith(str(PUB.resolve())) else str(p)


def load_script(name, fname):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / fname)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


# ===================================================================================== render stage (imaging-v2 SIF)
def render():
    import numpy as np
    from PIL import Image, ImageDraw
    T0 = time.time()
    for d in (OUT1, OUT2, TMP): d.mkdir(parents=True, exist_ok=True)
    sched = {"generator": "scripts/32_homepage_media.py", "panels": {}}
    sched["mri"] = render_mri(np, Image, ImageDraw)
    sched["sim"], fig2 = render_sim(np, Image, ImageDraw)
    sched["render_s"] = round(time.time() - T0, 1)
    json.dump(sched, open(TMP / "schedule.json", "w"), indent=1)
    print("render done", sched["render_s"], "s")


def scalebar(im, mm, mm_per_px, color, x0=22, bottom=22, thick=5):
    from PIL import ImageDraw
    L = mm / mm_per_px; y1 = im.height - bottom; d = ImageDraw.Draw(im)
    d.rectangle([x0, y1 - thick, x0 + L, y1], fill=color)
    return {"mm": mm, "length_px": round(L, 2), "x0_px": x0, "y_bottom_px": y1, "thickness_px": thick,
            "color": "#%02x%02x%02x" % color, "label": "none burned in; the page labels it"}


def render_mri(np, Image, ImageDraw):
    import nibabel as nib
    from scipy.ndimage import map_coordinates
    from mimdt.anatomy import load_mapping
    from mimdt.geometry import apply
    s06b = load_script("s06b", "06b_export_mri_label_rasters.py")
    PROC = Path(os.environ["MIMDT_DATA"]) / PROC_REL
    img = nib.load(str(PROC / "mri" / "t1_dixon_w.nii.gz")); I = np.asanyarray(img.dataobj).astype(np.float32)
    A = s06b.LPS_TO_RAS @ img.affine
    REF, PRED, evals, eval_idx, pred_map, unmapped = s06b.build_volumes(load_mapping(), I.shape)
    mri = json.load(open(D / "mri/mri.json"))
    assert [(s["index"], s["id"]) for s in mri["structures"]] == [(eval_idx[s.canonical_id], s.canonical_id) for s in evals], \
        "mri.json structures[] differ from the current mapping (re-run scripts 06/06b first)"
    pal = np.zeros((max(s["index"] for s in mri["structures"]) + 1, 3), np.float32)
    for s in mri["structures"]: pal[s["index"]] = s["rgb"]
    plane, ax = s06b.make_plane(A); kS = ax[2]
    VL = eval_idx["vastus_lateralis"]
    vl_idx = np.argwhere(REF == VL)[:, kS]; s_lo, s_hi = int(vl_idx.min()), int(vl_idx.max())
    pos = lambda idx: float(apply(A, np.array([[idx if q == kS else 0 for q in range(3)]]))[0][2])   # RAS z (superior), mm
    # schedule: proximal -> distal over every acquired slice containing reference VL voxels, then back (ping-pong, seamless)
    fwd = list(range(s_hi, s_lo - 1, -MRI_STRIDE))
    if fwd[-1] != s_lo: fwd.append(s_lo)
    schedule = fwd + fwd[-2:0:-1]
    # one intensity window for every slice = the website viewer window (script 06 norm8: 0.5/99.7 percentiles of I > 0)
    w_lo, w_hi = [float(v) for v in np.percentile(I[I > 0], [0.5, 99.7])]
    I8 = s06b.norm8(I)
    # fixed anatomical crop: union of the limb foreground (script 06 rule, I8 > 25) over the scheduled slices, +8 px margin,
    # then widened to 4:3 in millimetres (area outside the acquired field of view is padded with 0 = black)
    fgm = None
    for idx in fwd:
        g = plane(I8, "axial", idx)[0] > 25; fgm = g if fgm is None else (fgm | g)
    rr, cc = np.where(fgm); (sr, sc) = plane(I8, "axial", s_lo)[1]; sr, sc = float(sr), float(sc)
    r0, r1 = rr.min() - 8, rr.max() + 8; c0, c1 = cc.min() - 8, cc.max() + 8
    h_mm, w_mm = (r1 - r0 + 1) * sr, (c1 - c0 + 1) * sc
    if w_mm / h_mm < W / H: w_mm = h_mm * W / H
    else: h_mm = w_mm * H / W
    mmpx = h_mm / H; rc, cc_ = (r0 + r1) / 2, (c0 + c1) / 2
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    R = rc + (yy + 0.5 - H / 2) * mmpx / sr; C = cc_ + (xx + 0.5 - W / 2) * mmpx / sc
    coords = np.array([R, C])
    inside_fov = (R >= -0.5) & (R <= fgm.shape[0] - 0.5) & (C >= -0.5) & (C <= fgm.shape[1] - 0.5)

    def gray(idx):
        sl = plane(I, "axial", idx)[0].astype(np.float64)
        v = map_coordinates(sl, coords, order=3, mode="constant", cval=0.0, prefilter=True)
        return (np.clip((v - w_lo) / (w_hi - w_lo + 1e-6), 0, 1) * 255).round().astype(np.uint8)

    def labels(vol, idx):
        """smooth label upsampling on the identical sampling grid: argmax over bilinearly interpolated one-hot masks."""
        L = plane(vol, "axial", idx)[0]; present = [int(v) for v in np.unique(L) if v]
        best = map_coordinates((L == 0).astype(np.float32), coords, order=1, mode="constant", cval=1.0)   # background first
        out = np.zeros((H, W), np.int32)
        for v in present:
            p = map_coordinates((L == v).astype(np.float32), coords, order=1, mode="constant", cval=0.0)
            m = p > best; out[m] = v; best = np.maximum(best, p)
        return out

    def overlay(g, lab):
        rgb = np.repeat(g[..., None], 3, -1).astype(np.float32)
        fg = lab > 0
        edge = np.zeros_like(fg)
        edge[1:, :] |= lab[1:, :] != lab[:-1, :]; edge[:-1, :] |= lab[1:, :] != lab[:-1, :]
        edge[:, 1:] |= lab[:, 1:] != lab[:, :-1]; edge[:, :-1] |= lab[:, 1:] != lab[:, :-1]
        edge &= fg
        a = np.where(edge, MRI_EDGE_ALPHA, MRI_ALPHA)[..., None] * fg[..., None]
        out = rgb * (1 - a) + pal[lab] * a
        return out.round().astype(np.uint8)

    fa, fb = TMP / "mri_input", TMP / "mri_seg"
    for d in (fa, fb): shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    BAR_COLOR = (235, 235, 235)
    ab_bad = 0; ab_bg = 0; bar = None
    t0 = time.time()
    for idx in fwd:
        g = gray(idx); lab = labels(REF, idx)
        ia, ib = Image.fromarray(g).convert("RGB"), Image.fromarray(overlay(g, lab))
        bar = scalebar(ia, BAR_MM_MRI, mmpx, BAR_COLOR); scalebar(ib, BAR_MM_MRI, mmpx, BAR_COLOR)
        na, nb = np.asarray(ia), np.asarray(ib)
        bg = lab == 0; ab_bg += int(bg.sum()); ab_bad += int((na[bg] != nb[bg]).any(-1).sum())   # A == B wherever no label
        ia.save(fa / f"slice_{idx:04d}.png", compress_level=1); ib.save(fb / f"slice_{idx:04d}.png", compress_level=1)
    for d in (fa, fb):
        for i, idx in enumerate(schedule): os.symlink(f"slice_{idx:04d}.png", d / f"f_{i:04d}.png")
    assert ab_bad == 0, f"A/B differ on {ab_bad} unlabelled pixels"
    mid = fwd[len(fwd) // 2]; mid_frame = schedule.index(mid)
    for d, name in ((fa, "mri-input"), (fb, "mri-seg")):
        Image.open(d / f"slice_{mid:04d}.png").save(OUT1 / f"{name}-poster.webp", "WEBP", quality=92, method=6)
    # optional comparison poster: automatic MuscleMap prediction, same slice, crop, grid, palette and style
    gp = gray(mid); ip = Image.fromarray(overlay(gp, labels(PRED, mid))); scalebar(ip, BAR_MM_MRI, mmpx, BAR_COLOR)
    ip.save(OUT1 / "mri-pred-poster.webp", "WEBP", quality=92, method=6)
    # previews for visual QA (few files, $MIMDT_WORK)
    pv_dir = Path(os.environ.get("HM32_PREVIEW", TMP / "preview")); pv_dir.mkdir(parents=True, exist_ok=True)
    for idx in (fwd[0], mid, fwd[-1]):
        for d, n in ((fa, "A"), (fb, "B")): shutil.copy(d / f"slice_{idx:04d}.png", pv_dir / f"mri_{n}_{idx:04d}.png")
    present_mid = sorted(int(v) for v in np.unique(plane(REF, "axial", mid)[0]) if v)
    print(f"MRI: VL slices {s_lo}..{s_hi} ({len(fwd)} unique, {len(schedule)} loop frames), crop {r0}:{r1},{c0}:{c1} px -> "
          f"{w_mm:.1f}x{h_mm:.1f} mm, {mmpx:.4f} mm/px, window {w_lo:.1f}..{w_hi:.1f}, A/B bg px checked {ab_bg}, {time.time()-t0:.1f}s")
    return {
        "volume": f"$MIMDT_DATA/{PROC_REL}/mri/t1_dixon_w.nii.gz",
        "reference_labels": f"$MIMDT_DATA/{PROC_REL}/ref/ref_structures_layered.nii.gz (+ ref_structures_layered.json); "
                            "segments -> structures[].index via configs/anatomy_mapping.csv (scripts/06b build_volumes)",
        "prediction_labels": f"$MIMDT_DATA/{PROC_REL}/pred/w_dseg.nii.gz (MuscleMap v1.4, nearest-neighbour onto the image grid)",
        "palette": "web/public/demo-data/mri/mri.json structures[].rgb (website palette, same index space)",
        "orientation": "axial, viewed from the feet (radiological): rows anterior->posterior, columns patient right->left "
                       "(plane() of scripts/06, verbatim via scripts/06b make_plane)",
        "slice_axis_voxel": int(kS), "slice_spacing_mm": round(float(abs(A[2, kS])), 4), "in_plane_spacing_mm": [round(sr, 4), round(sc, 4)],
        "vl_slice_range": [s_lo, s_hi], "vl_position_range_mm": [round(pos(s_lo), 1), round(pos(s_hi), 1)],
        "stride": MRI_STRIDE, "fps": MRI_FPS, "order": "proximal->distal over every scheduled slice, then distal->proximal "
        "excluding both end slices (ping-pong; loop is seamless, end slices are shown once per loop)",
        "slices": schedule, "positions_mm": [round(pos(i), 1) for i in schedule], "position_axis": "scanner RAS z (superior +), mm",
        "unique_slices": len(fwd), "frame_count": len(schedule),
        "poster": {"slice": int(mid), "position_mm": round(pos(mid), 1), "loop_frame": int(mid_frame), "rule": "middle slice of the forward schedule"},
        "window": {"lo": round(w_lo, 2), "hi": round(w_hi, 2), "rule": "0.5/99.7 percentiles of all voxels > 0 (script 06 norm8); "
                   "applied after in-plane bicubic resampling; identical for every slice and for A and B"},
        "crop": {"plane_px_rows_cols": [int(r0), int(r1), int(c0), int(c1)], "width_mm": round(w_mm, 1), "height_mm": round(h_mm, 1),
                 "mm_per_px": round(mmpx, 5), "rule": "union of limb foreground (I8 > 25) over the scheduled slices + 8 px, widened to 4:3; "
                 "outside the acquired field of view = 0 (black)", "fov_fraction_in_frame": round(float(inside_fov.mean()), 3)},
        "resampling": "image: bicubic (order 3) in-plane only, no inter-slice interpolation (real slices only); labels: same sampling "
                      "grid, argmax of bilinearly interpolated one-hot masks (0.5 iso-contour); one coordinate grid for A, B and pred",
        "overlay": {"fill_alpha": MRI_ALPHA, "edge_alpha": MRI_EDGE_ALPHA, "edge": "1 px label boundary"},
        "ab_alignment": {"identical_slice_per_frame": True, "unlabelled_pixels_checked": ab_bg, "unlabelled_pixels_differing": ab_bad,
                         "rule": "B equals A exactly wherever the reference label is 0 (pre-encode PNGs)"},
        "structures_at_poster_slice": [s["id"] for s in mri["structures"] if s["index"] in present_mid],
        "scale_bar": bar,
        "frames_dir": {"mri-input": str(fa), "mri-seg": str(fb)},
    }


def render_sim(np, Image, ImageDraw):
    import trimesh, pyvista as pv
    pv.OFF_SCREEN = True
    s22 = load_script("s22", "22_paired_anchor.py")
    T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
    BONE, VLC, EDGE = "#e7e0d1", "#b3473e", "#5b2019"          # scripts/23_figure1.py
    surf = json.load(open(D / "deformation/vl_surface.json")); V0 = np.array(surf["V0_femur_frame"], float); F = np.array(surf["F"], int)
    TF = T34(np.array(surf["femur_ref_pose"]).ravel()); TFI = np.linalg.inv(TF)
    ca, A = s22.decode(CLIP_ID, V0); n = len(A)
    assert ca["frame_step"] == 1 and abs(ca["time"][1] - 0.02) < 1e-9 and n == len(ca["time"]) == len(ca["knee_deg"])
    scene = trimesh.load(D / "anatomy/reference.glb")
    G = {nm: scene.geometry[scene.graph[nm][1]].copy().apply_transform(scene.graph[nm][0]) for nm in scene.graph.nodes_geometry}
    BODY = ca["body_of_structure"]; BONES = ("femur", "patella", "tibia", "fibula")
    gate = json.load(open(ROOT / "results/fem_diag/promotion_gate.json")); bad = set(gate["inadmissible_frames"])

    def world(nm, k):           # ground frame (OpenSim: x anterior, y superior, z right), frame k
        Db = T34(ca["bones"][BODY[nm]][k]); v = np.asarray(G[nm].vertices, float); return v @ Db[:3, :3].T + Db[:3, 3], np.asarray(G[nm].faces)

    def ff(nm, k):              # femur frame (x anterior, y proximal, z lateral), frame k
        Db = T34(ca["bones"][BODY[nm]][k]); Df = T34(ca["bones"]["femur_r"][k]); M = TFI @ np.linalg.inv(Df) @ Db
        v = np.asarray(G[nm].vertices, float); return v @ M[:3, :3].T + M[:3, 3], np.asarray(G[nm].faces)

    def vl_world(k):
        M = T34(ca["bones"]["femur_r"][k]) @ TF; return A[k] @ M[:3, :3].T + M[:3, 3]

    def poly(v, f): return pv.PolyData(v, np.hstack([np.full((len(f), 1), 3), f]).astype(np.int64))

    def light_rig(pl):          # scripts/23_figure1.py
        pl.remove_all_lights()
        key = pv.Light(light_type="camera light", intensity=0.85); key.position = (0.6, 0.9, 1.0); key.focal_point = (0, 0, 0)
        fill = pv.Light(light_type="camera light", intensity=0.35); fill.position = (-1.0, -0.2, 0.8); fill.focal_point = (0, 0, 0)
        head = pv.Light(light_type="headlight", intensity=0.18)
        for l in (key, fill, head): pl.add_light(l)

    def set_cam(pl, center, d, up, half):   # scripts/23_figure1.py set_cam with an explicit up vector
        pl.camera.focal_point = center; pl.camera.position = center + d * 2.0; pl.camera.up = tuple(up)
        pl.enable_parallel_projection(); pl.camera.parallel_scale = half; pl.camera.clipping_range = (0.5, 4.0)

    def frame_fit(P, d, up, margin=1.06):
        d = d / np.linalg.norm(d); up = up - (up @ d) * d; up /= np.linalg.norm(up); r = np.cross(up, d)
        x, y = P @ r, P @ up; lo, hi = np.array([x.min(), y.min()]), np.array([x.max(), y.max()])
        half = max((hi[1] - lo[1]) / 2 * margin, (hi[0] - lo[0]) / 2 * margin * H / W); c2 = (lo + hi) / 2
        return c2[0] * r + c2[1] * up + (P @ d).mean() * d, half, up, r

    def shoot(meshes, cam, vl_opacity=1.0):
        """vl_opacity < 1: exact single-layer translucency by compositing an opaque render with a bones-only render
        (identical camera): out = a*full + (1-a)*bones_only; pixels without VL are identical in both renders."""
        if vl_opacity < 1:
            full = np.asarray(shoot(meshes, cam), np.float32); bo = np.asarray(shoot([m for m in meshes if m[2] == "bone"], cam), np.float32)
            return Image.fromarray((vl_opacity * full + (1 - vl_opacity) * bo).round().astype(np.uint8))
        pl = pv.Plotter(off_screen=True, window_size=(W * SS, H * SS), lighting="none"); pl.set_background("white"); light_rig(pl)
        for v, f, kind in meshes:
            if kind == "bone":
                pl.add_mesh(poly(v, f), color=BONE, smooth_shading=True, ambient=0.28, diffuse=0.72, specular=0.0,
                            silhouette=dict(color="#9c968a", line_width=1.2 * SS))
            else:
                pl.add_mesh(poly(v, f), color=VLC, smooth_shading=True, ambient=0.22, diffuse=0.78, specular=0.12, specular_power=18,
                            silhouette=dict(color=EDGE, line_width=2.0 * SS))
        set_cam(pl, *cam)
        im = Image.fromarray(pl.screenshot(None, return_img=True, transparent_background=False)).convert("RGB"); pl.close()
        return im.resize((W, H), Image.LANCZOS)

    frames = list(range(n))                                 # every solver output frame, forward only
    loop = frames + [frames[-1]] * HOLD_FRAMES
    # ---- C: ground-fixed lateral view (from +z = lateral side of the right leg), union framing over all frames
    vC, upC = np.array([0.0, 0.0, 1.0]), np.array([0.0, 1.0, 0.0])
    allC = np.vstack([np.vstack([world(nm, k)[0] for nm in BONES] + [vl_world(k)]) for k in frames])
    cC, hC, upC, rC = frame_fit(allC, vC, upC, 1.05); camC = (cC, vC, upC, hC); mmpxC = 2 * hC * 1e3 / H
    # ---- D: femur-fixed close-up, Figure 1 view direction (data-selected, scripts/23), femur long axis horizontal
    f1 = json.load(open(D / "figure1/figure1.json")); vD = np.array(f1["camera"]["view_dir"], float); vD /= np.linalg.norm(vD)
    upD0 = np.array([1.0, 0.0, 0.0])                         # femur anterior -> screen up; distal -> screen right (as in C)
    # framing: VL over all frames (decoded surface) + patella, but only the distal VL_KEEP of the VL length so the belly fills the frame
    VL_KEEP = float(os.environ.get("HM32_VL_KEEP", 0.68))
    ys = np.concatenate([A[k][:, 1] for k in frames]); y_cut = ys.min() + VL_KEEP * (ys.max() - ys.min())   # femur y = proximal
    allD = np.vstack([A[k][A[k][:, 1] <= y_cut] for k in frames] + [ff("patella", k)[0] for k in frames])
    cD, hD, upD, rD = frame_fit(allD, vD, upD0, 1.02); camD = (cD, vD, upD, hD); mmpxD = 2 * hD * 1e3 / H

    fc, fd = TMP / "knee_motion", TMP / "muscle_closeup"
    for d in (fc, fd): shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    BARC = (60, 60, 60); t0 = time.time(); barC = barD = None
    for k in frames:
        mc = [(*world(nm, k), "bone") for nm in BONES] + [(vl_world(k), F, "vl")]
        im = shoot(mc, camC, VL_OPACITY_C); barC = scalebar(im, BAR_MM_3D, mmpxC, BARC); im.save(fc / f"sim_{k:03d}.png", compress_level=1)
        md = [(*ff(nm, k), "bone") for nm in BONES] + [(A[k], F, "vl")]
        im = shoot(md, camD); barD = scalebar(im, BAR_MM_3D, mmpxD, BARC); im.save(fd / f"sim_{k:03d}.png", compress_level=1)
    for d in (fc, fd):
        for i, k in enumerate(loop): os.symlink(f"sim_{k:03d}.png", d / f"f_{i:04d}.png")
    print(f"sim frames {len(frames)} x2 rendered in {time.time()-t0:.1f}s; C {mmpxC:.4f} mm/px, D {mmpxD:.4f} mm/px")
    for d, name in ((fc, "knee-motion"), (fd, "muscle-closeup")):
        Image.open(d / f"sim_{POSTER_SIM_FRAME:03d}.png").save(OUT1 / f"{name}-poster.webp", "WEBP", quality=90, method=6)
    pv_dir = Path(os.environ.get("HM32_PREVIEW", TMP / "preview")); pv_dir.mkdir(parents=True, exist_ok=True)
    for k in (0, 42, 66, 109):
        shutil.copy(fc / f"sim_{k:03d}.png", pv_dir / f"C_{k:03d}.png"); shutil.copy(fd / f"sim_{k:03d}.png", pv_dir / f"D_{k:03d}.png")

    # ---- Figure 2: reproducible frame rule tied to the data (QC-failed frames excluded)
    act = np.array(ca["activation"]); knee = np.array(ca["knee_deg"]); tcy = np.array(ca["time"])
    def admissible_from(k, step=1):
        while k in bad: k += step
        return int(k)
    half_rise = act[0] + 0.5 * (act.max() - act[0])
    k_peak = int(act.argmax())
    sel = {"t1": (admissible_from(0), "first solver frame (flexed start of the extension), next admissible frame if QC-failed"),
           "t2": (admissible_from(int(np.argmax(act >= half_rise))), "activation rise: first frame with a >= a0 + 0.5 (a_max - a0), "
                  "next admissible frame if QC-failed"),
           "t3": (admissible_from(int(gate["representative_frame_by_rule"]["frame"])), "E25 representative frame (max paired "
                  "active-vs-passive RMS among admissible frames; = Figure 1 poster frame)"),
           "t4": (admissible_from(int(knee.argmin())), "maximum knee extension (minimum knee flexion angle), next admissible frame if QC-failed")}
    sel["t3"] = (sel["t3"][0], sel["t3"][1] + f"; {sel['t3'][0] - k_peak:+d} frames from the activation peak (frame {k_peak}, a = {act[k_peak]:.4f})")
    ks = [v[0] for v in sel.values()]
    assert not (set(ks) & bad) and ks == sorted(ks) and len(set(ks)) == 4, ks
    for name, (k, _) in sel.items():
        Image.open(fd / f"sim_{k:03d}.png").save(OUT2 / f"{name}.webp", "WEBP", quality=90, method=6)
    # cycle position in the UCI trial: index range from the FEM trajectory inputs, verified against the EMG json series
    traj = json.load(open(ROOT / "results/deformation/fem_trajectory_inputs.json"))["uci_cycle"]
    i0, i1 = traj["cycle_index_range"]
    emg = json.load(open(D / "signals/emg_uci_n1_seated.json")); et = np.array(emg["time"])
    assert i1 - i0 + 1 == n
    T_TRIAL0 = float(et[i0])
    d_act = float(np.abs(np.array(emg["activation_VM"][i0:i1 + 1]) - act).max())
    d_act_ch = float(np.abs(np.array(emg["channels"]["VM"]["activation_50hz"][i0:i1 + 1]) - act).max())
    d_knee = float(np.abs(np.array(emg["knee_deg"][i0:i1 + 1]) - knee).max())
    d_time = float(np.abs(et[i0:i1 + 1] - T_TRIAL0 - tcy).max())
    assert d_act < 1e-6 and d_knee < 1e-6 and d_time < 1e-9, (d_act, d_knee, d_time)
    bp = emg["emg_vm_bandpass_250hz"]; b0, bdt = float(bp["time0"]), float(bp["dt"])
    j0 = int(round((T_TRIAL0 - b0) / bdt)); j1 = int(round((T_TRIAL0 + tcy[-1] - b0) / bdt))
    assert abs(b0 + j0 * bdt - T_TRIAL0) < 1e-9 and abs(b0 + j1 * bdt - T_TRIAL0 - tcy[-1]) < 1e-9
    assert bp["mV"] == emg["channels"]["VM"]["bandpass_mV_250hz"]
    sc = ca["scalars"]
    fig2 = {
        "what": "Figure 2: femur-fixed close-ups of the simulated vastus lateralis (active run, decoded FEM surface, no exaggeration) "
                "at four frames of one seated knee-extension cycle, plus the recorded signals of that cycle on one cycle-time axis",
        "clip": CLIP_ID, "run": ca["run"], "run_dir": gate["active"]["run"], "variant": ca["variant"],
        "camera": "identical to Figure 1 panel D (muscle-closeup): femur-fixed orthographic, same view, scale, lights, crop",
        "mm_per_px": round(mmpxD, 5), "scale_bar": barD, "image_px": [W, H],
        "selection_rule": {k: v[1] for k, v in sel.items()},
        "qc_excluded_frames": sorted(bad), "qc_source": "results/fem_diag/promotion_gate.json inadmissible_frames (E25 gate)",
        "activation_peak": {"frame": k_peak, "t_cycle_s": round(float(tcy[k_peak]), 3), "activation": float(act[k_peak])},
        "half_rise_threshold": round(float(half_rise), 4),
        "frames": [{"id": name, "file": rel_pub(OUT2 / f"{name}.webp"), "index": k, "t_cycle_s": round(float(tcy[k]), 3),
                    "t_trial_s": round(T_TRIAL0 + float(tcy[k]), 3), "knee_deg": float(knee[k]), "activation": float(act[k]),
                    "tendon_force_N": float(sc["tendon_F_N"][k]), "tendon_force_label": "model",
                    "min_detF": float(sc["min_detF"][k]), "volume_rel": float(sc["volume_rel"][k])} for name, (k, _) in sel.items()],
        "time_base": {"cycle_time_zero_trial_s": round(T_TRIAL0, 4), "cycle_trial_window_s": [round(T_TRIAL0, 4), round(T_TRIAL0 + float(tcy[-1]), 4)],
                      "trial": "UCI EMG Lower Limb, subject N1, seated knee extension (file N_TXT/1Nsen.txt)",
                      "cycle_index_range_50hz": [i0, i1], "source": "results/deformation/fem_trajectory_inputs.json uci_cycle"},
        "signals": {
            "t_s": [round(float(t), 3) for t in tcy],
            "knee_deg": {"values": ca["knee_deg"], "unit": "deg (knee flexion)", "source": "clip (recorded goniometer, UCI N1), 50 Hz"},
            "activation": {"values": ca["activation"], "unit": "1 (normalized to trial peak envelope; no MVC)",
                           "source": "clip activation = VM activation (first-order dynamics, tau_act 15 ms, tau_deact 50 ms), 50 Hz; "
                                     "solver input"},
            "tendon_force_N": {"values": sc["tendon_F_N"], "unit": "N", "label": "model", "source": "clip scalars (FEM run CSV via script 18)"},
            "min_detF": {"values": sc["min_detF"], "unit": "1", "source": "clip scalars (worst element J per output frame)"},
            "emg_vm_bandpass": {"t0_s": round(b0 + j0 * bdt - T_TRIAL0, 6), "dt_s": bdt, "values": bp["mV"][j0:j1 + 1], "unit": "mV",
                                "n": j1 - j0 + 1, "trial_window_s": [round(b0 + j0 * bdt, 4), round(b0 + j1 * bdt, 4)],
                                "source": "emg_uci_n1_seated.json emg_vm_bandpass_250hz (display series: band-passed at 1 kHz, "
                                          "anti-alias resampled to 250 Hz for display only)",
                                "note": "vastus medialis (VM) surface EMG; VM is the recorded proxy for the unrecorded vastus lateralis"},
            "emg_vm_envelope": {"values": emg["channels"]["VM"]["envelope_mV_50hz"][i0:i1 + 1], "unit": "mV", "rate_hz": 50,
                                "source": "emg_uci_n1_seated.json channels.VM.envelope_mV_50hz"},
            "excitation_vm": {"values": emg["channels"]["VM"]["excitation_50hz"][i0:i1 + 1], "unit": "1", "rate_hz": 50,
                              "source": "emg_uci_n1_seated.json channels.VM.excitation_50hz"},
        },
        "consistency": {"clip_activation_vs_emg_activation_VM_max_abs_diff": d_act,
                        "clip_activation_vs_channels.VM.activation_50hz_max_abs_diff": d_act_ch,
                        "clip_knee_vs_emg_knee_max_abs_diff_deg": d_knee, "time_alignment_max_err_s": d_time,
                        "n_overlap_samples": n},
        "provenance": ["measured_emg", "measured_motion", "cross_subject_transfer", "fem_simulation"],
        "provenance_note": {"en": "MRI anatomy of one public subject (UM, CC0); knee angle and VM EMG recorded from another person "
                                  "(UCI N1, CC BY 4.0), transferred; vastus lateralis simulated (FEM)",
                            "zh": "单一公开受试者的 MRI 解剖（UM，CC0）；膝角与股内侧肌 EMG 来自另一人（UCI N1，CC BY 4.0），跨受试者迁移；股外侧肌为有限元模拟"},
        "license_attribution": "UCI EMG dataset in Lower Limb (doi:10.24432/C5ZW3P), CC BY 4.0 (Sanchez & Sotelo 2014)",
        "reproduce": "sbatch scripts/32_homepage_media_job.sh",
    }
    json.dump(fig2, open(OUT2 / "figure2.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print("figure2 frames", {k: v[0] for k, v in sel.items()}, "act diff", d_act, d_act_ch, "knee diff", d_knee)
    sim = {
        "clip": CLIP_ID, "run": ca["run"], "run_dir": gate["active"]["run"], "variant": ca["variant"],
        "solver_frames": loop, "unique_solver_frames": len(frames), "hold_frames": HOLD_FRAMES,
        "cycle_time_s": [round(float(tcy[k]), 3) for k in loop], "knee_deg": [float(knee[k]) for k in loop],
        "activation": [float(act[k]) for k in loop],
        "trial_time_s": [round(T_TRIAL0 + float(tcy[k]), 3) for k in loop],
        "fps": SIM_FPS, "solver_dt_s": 0.02, "playback_speed": SIM_FPS * 0.02,
        "poster": {"solver_frame": POSTER_SIM_FRAME, "t_cycle_s": round(float(tcy[POSTER_SIM_FRAME]), 3),
                   "knee_deg": float(knee[POSTER_SIM_FRAME]), "activation": float(act[POSTER_SIM_FRAME])},
        "qc_inadmissible_frames": sorted(bad),
        "camera_C": {"projection": "orthographic", "frame": "ground (OpenSim: x anterior, y superior, z right), fixed for all frames",
                     "view_dir": vC.tolist(), "up": np.round(upC, 4).tolist(), "center_m": np.round(cC, 5).tolist(),
                     "parallel_half_height_m": round(hC, 5), "mm_per_px": round(mmpxC, 5),
                     "framing": "union of femur, patella, tibia, fibula and VL over all solver frames, 5 % margin",
                     "vl_opacity": VL_OPACITY_C, "vl_opacity_note": "VL drawn translucent (context) so the femur behind it stays visible: composite a*render(bones+VL) + (1-a)*render(bones only), same camera",
                     "note": "the femur is fixed in the ground frame in this trial (constant femur transform), so this view is also femur-fixed"},
        "camera_D": {"projection": "orthographic", "frame": "femur (x anterior, y proximal, z lateral): femur-fixed",
                     "view_dir": np.round(vD, 4).tolist(), "up": np.round(upD, 4).tolist(), "center_m": np.round(cD, 5).tolist(),
                     "parallel_half_height_m": round(hD, 5), "mm_per_px": round(mmpxD, 5),
                     "view_source": "web/public/demo-data/figure1/figure1.json camera.view_dir (scripts/23 data-selected view)",
                     "framing": f"distal {VL_KEEP:.0%} of the VL length over all frames + patella over all frames, 2 % margin "
                                "(the proximal part of the VL leaves the frame on the left)"},
        "lights": "scripts/23 light_rig: camera key (0.6,0.9,1.0) 0.85, fill (-1,-0.2,0.8) 0.35, headlight 0.18; bone matte, VL specular 0.12",
        "colors": {"bone": BONE, "vl": VLC, "vl_edge": EDGE}, "supersampling": SS,
        "scale_bar": {"knee-motion": barC, "muscle-closeup": barD},
        "same_frames_C_D": {"identical_list": True, "n": len(loop)},
        "frames_dir": {"knee-motion": str(fc), "muscle-closeup": str(fd)},
        "figure2_frames": {k: v[0] for k, v in sel.items()},
    }
    return sim, fig2


# ===================================================================================== encode stage (playwright SIF; stdlib only)
def sh(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(f"{' '.join(cmd)}\n{r.stderr[-2000:]}")
    return r.stdout


VF = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]


def enc_mp4(src, fps, out, crf):
    sh(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{src}/f_%04d.png", "-vf", VF, "-c:v", "libx264",
        "-profile:v", "high", "-preset", "veryslow", "-crf", str(crf), "-g", str(2 * fps), *TAGS, "-movflags", "+faststart", "-an", str(out)])


def enc_webm(src, fps, out, crf):
    sh(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{src}/f_%04d.png", "-vf", VF, "-c:v", "libvpx-vp9",
        "-b:v", "0", "-crf", str(crf), "-row-mt", "1", "-deadline", "good", "-cpu-used", "1", "-g", str(4 * fps), *TAGS, "-an", str(out)])


def probe(f):
    j = json.loads(sh(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries",
                       "stream=codec_name,profile,level,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,pix_fmt,color_space"
                       ":format=duration,size,format_name", "-of", "json", str(f)]))
    s, fm = j["streams"][0], j["format"]
    num, den = map(int, s["r_frame_rate"].split("/"))
    return {"codec_name": s["codec_name"], "profile": s.get("profile"), "level": s.get("level"), "width": s["width"], "height": s["height"],
            "fps": num / den, "frames": int(s["nb_read_frames"]), "pix_fmt": s.get("pix_fmt"), "color_space": s.get("color_space"),
            "duration_s": float(fm["duration"]), "bytes": int(fm["size"])}


def avc1_string(mp4):
    b = Path(mp4).read_bytes(); i = b.find(b"avcC")
    assert i > 0, "no avcC box"
    return "avc1.%02x%02x%02x" % (b[i + 5], b[i + 6], b[i + 7])


VP9_LEVELS = [(10, 36864, 829440), (11, 73728, 2764800), (20, 122880, 4608000), (21, 245760, 9216000), (30, 552960, 20736000),
              (31, 983040, 36864000), (40, 2228224, 83558400), (41, 2228224, 160432128), (50, 8912896, 311951360)]


def vp9_string(w, h, fps, profile="0", bitdepth=8):
    ps, sr = w * h, w * h * fps
    lvl = next(l for l, mps, msr in VP9_LEVELS if ps <= mps and sr <= msr)
    return "vp09.%02d.%02d.%02d" % (int(profile), lvl, bitdepth)


def encode_panel(src, fps, n_expected, stem, crf_mp4, crf_webm, max_mp4, max_webm):
    mp4, webm = OUT1 / f"{stem}.mp4", OUT1 / f"{stem}.webm"
    tries = {"mp4": [], "webm": []}
    c = crf_mp4
    while True:
        enc_mp4(src, fps, mp4, c); sz = mp4.stat().st_size; tries["mp4"].append([c, sz])
        if sz <= SIZE_TARGET or c >= max_mp4: break
        c += 2
    c = crf_webm
    while True:
        enc_webm(src, fps, webm, c); sz = webm.stat().st_size; tries["webm"].append([c, sz])
        if sz <= SIZE_TARGET or c >= max_webm: break
        c += 3
    pm, pw = probe(mp4), probe(webm)
    for p in (pm, pw):
        assert p["width"] == W and p["height"] == H and p["frames"] == n_expected and abs(p["fps"] - fps) < 1e-9, (stem, p)
    vp_prof = {"Profile 0": "0", "Profile 1": "1", "Profile 2": "2", "Profile 3": "3"}.get(pw["profile"], "0")
    return {"file": rel_pub(mp4), "webm": rel_pub(webm), "width": W, "height": H, "fps": fps, "frame_count": n_expected,
            "duration_s": round(n_expected / fps, 4),
            "mp4": {"codec": avc1_string(mp4), "type": f'video/mp4; codecs="{avc1_string(mp4)}"', "bytes": pm["bytes"],
                    "profile": pm["profile"], "level": pm["level"], "pix_fmt": pm["pix_fmt"], "crf": tries["mp4"][-1][0],
                    "ffprobe_frames": pm["frames"], "ffprobe_duration_s": pm["duration_s"], "crf_ladder": tries["mp4"],
                    "encoder": "libx264 -profile:v high -preset veryslow, yuv420p bt709 tv range, +faststart, no audio"},
            "webm_info": {"codec": vp9_string(W, H, fps, vp_prof), "type": f'video/webm; codecs="{vp9_string(W, H, fps, vp_prof)}"',
                          "bytes": pw["bytes"], "profile": pw["profile"], "pix_fmt": pw["pix_fmt"], "crf": tries["webm"][-1][0],
                          "ffprobe_frames": pw["frames"], "ffprobe_duration_s": pw["duration_s"], "crf_ladder": tries["webm"],
                          "level_note": "VP9 level derived from the VP9 level limits (picture size, luma sample rate); profile from ffprobe",
                          "encoder": "libvpx-vp9 constant quality (-b:v 0 -crf), -deadline good -cpu-used 1, yuv420p bt709, no audio"}}


def encode():
    sched = json.load(open(TMP / "schedule.json")); m, s = sched["mri"], sched["sim"]
    nA = m["frame_count"]; nS = len(s["solver_frames"])
    P = {}
    for stem, key in (("mri-input", "mri-input"), ("mri-seg", "mri-seg")):
        P[stem] = encode_panel(m["frames_dir"][key], m["fps"], nA, stem, 24, 38, 26, 41)   # MRI quality floor: CRF <= 26 / 41
    for stem in ("knee-motion", "muscle-closeup"):
        P[stem] = encode_panel(s["frames_dir"][stem], s["fps"], nS, stem, 20, 31, 26, 40)
    for stem in P:
        P[stem]["poster"] = rel_pub(OUT1 / f"{stem}-poster.webp"); P[stem]["poster_bytes"] = (OUT1 / f"{stem}-poster.webp").stat().st_size
    mri_sched = {"slice_indices": m["slices"], "positions_mm": m["positions_mm"], "position_axis": m["position_axis"],
                 "poster": m["poster"], "order": m["order"]}
    sim_sched = {"solver_frames": s["solver_frames"], "cycle_time_s": s["cycle_time_s"], "trial_time_s": s["trial_time_s"],
                 "knee_deg": s["knee_deg"], "activation": s["activation"], "poster": s["poster"]}
    speed = {"en": f"played at {s['fps']} fps = {s['playback_speed']:.1f}x real time (solver output every 0.02 s); every solver frame "
                   f"forward only, then a {s['hold_frames'] / s['fps']:.2f} s hold of the last frame (the cycle does not close)",
             "zh": f"以 {s['fps']} fps 播放 = 实际速度的 {s['playback_speed']:.1f} 倍（求解器每 0.02 s 输出一帧）；逐帧正向播放，"
                   f"末帧停留 {s['hold_frames'] / s['fps']:.2f} s 后循环（该周期首尾不闭合）"}
    prov = {
        "mri-input": ({"en": "MRI, one public subject (UM, CC0)", "zh": "MRI，单一公开受试者（UM，CC0）"}, ["image_derived"]),
        "mri-seg": ({"en": "expert reference labels (the labels the simulated muscle geometry is built from)",
                     "zh": "专家参考标注（模拟肌肉几何即由其构建）"}, ["published_reference"]),
        "knee-motion": ({"en": "recorded knee extension (UCI N1, another person), skeletal model",
                         "zh": "记录的伸膝运动（UCI N1，另一人），骨骼模型"}, ["measured_motion", "cross_subject_transfer", "image_derived"]),
        "muscle-closeup": ({"en": "simulated vastus lateralis (FEM), activation proxy on",
                            "zh": "模拟的股外侧肌（有限元），激活代理开启"}, ["fem_simulation", "measured_emg", "cross_subject_transfer"]),
    }
    for stem, (lab, cats) in prov.items():
        P[stem]["provenance_label"] = lab; P[stem]["provenance"] = cats
        if stem.startswith("mri"):
            P[stem]["frame_schedule"] = mri_sched
        else:
            P[stem]["frame_schedule"] = sim_sched; P[stem]["playback"] = speed
    P["mri-input"]["source"] = {"volume": m["volume"]}
    P["mri-seg"]["source"] = {"volume": m["volume"], "labels": m["reference_labels"], "palette": m["palette"]}
    for stem in ("knee-motion", "muscle-closeup"):
        P[stem]["source"] = {"clip": f"demo-data/clips/{s['clip']}.json", "clip_id": s["clip"], "fem_run": s["run"], "fem_run_dir": s["run_dir"],
                             "bones": "demo-data/anatomy/reference.glb (expert-label-derived meshes) moved by the clip bone transforms",
                             "rest_mesh": "demo-data/deformation/vl_surface.json"}
    P["knee-motion"]["camera"] = s["camera_C"]; P["muscle-closeup"]["camera"] = s["camera_D"]
    P["knee-motion"]["scale_bar"] = s["scale_bar"]["knee-motion"]; P["muscle-closeup"]["scale_bar"] = s["scale_bar"]["muscle-closeup"]
    P["mri-input"]["scale_bar"] = P["mri-seg"]["scale_bar"] = m["scale_bar"]
    pred = {"poster": rel_pub(OUT1 / "mri-pred-poster.webp"), "bytes": (OUT1 / "mri-pred-poster.webp").stat().st_size, "width": W, "height": H,
            "slice": m["poster"]["slice"], "position_mm": m["poster"]["position_mm"], "labels": m["prediction_labels"],
            "provenance_label": {"en": "automatic segmentation (MuscleMap v1.4, pretrained, no fine-tuning)",
                                 "zh": "自动分割（MuscleMap v1.4，预训练，未微调）"}, "provenance": ["model_inferred"],
            "note": "optional comparison panel; same slice, crop, sampling grid, palette and overlay style as mri-seg-poster"}
    # cross-panel checks
    assert P["mri-input"]["frame_schedule"] is P["mri-seg"]["frame_schedule"] and P["mri-input"]["frame_count"] == P["mri-seg"]["frame_count"]
    assert P["knee-motion"]["frame_schedule"] is P["muscle-closeup"]["frame_schedule"] and P["knee-motion"]["frame_count"] == P["muscle-closeup"]["frame_count"]
    man = {
        "what": "Homepage Figure 1 media (2x2 teaser): A MRI input, B expert reference labels, C recorded knee motion on the skeletal "
                "model, D simulated vastus lateralis close-up. Text-free frames (optional mm scale bar only, labelled by the page).",
        "paths_relative_to": "web/public (site base URL)",
        "panels": {"A": P["mri-input"], "B": P["mri-seg"], "C": P["knee-motion"], "D": P["muscle-closeup"]},
        "extra": {"mri-pred": pred},
        "pairs": {"A_B": {"same_frame_schedule": True, "same_crop_and_sampling_grid": True, "fps": m["fps"], "frame_count": nA,
                          "pixel_check": m["ab_alignment"]},
                  "C_D": {"same_solver_frames": True, "fps": s["fps"], "frame_count": nS, "timestamps_identical": True}},
        "size_note": "target <= 400 kB per file met for C and D; for A and B the CRF ladder stops at a quality floor (H.264 CRF 26, "
                     "VP9 CRF 41) because higher CRF visibly blurred MRI texture/edges (tested: H.264 CRF 30 = 0.56/0.76 MB, still soft)",
        "mri": {k: m[k] for k in ("orientation", "slice_spacing_mm", "in_plane_spacing_mm", "vl_slice_range", "vl_position_range_mm",
                                  "stride", "unique_slices", "window", "crop", "resampling", "overlay", "structures_at_poster_slice")},
        "simulation": {k: s[k] for k in ("clip", "run", "run_dir", "variant", "solver_dt_s", "playback_speed", "hold_frames",
                                         "qc_inadmissible_frames", "lights", "colors", "supersampling")},
        "qc_note": {"en": "solver frames 20-22 and 103-104 did not pass the E25 numerical quality gate; they are played for continuity "
                          "and are not used as figure stills", "zh": "求解器第 20–22 与 103–104 帧未通过 E25 数值质量门限；视频中为保持连续性仍播放，但不用作静态图"},
        "figure2": "media/figure2/figure2.json",
        "generator": "scripts/32_homepage_media.py", "reproduce": "sbatch scripts/32_homepage_media_job.sh",
        "render_s": sched["render_s"],
    }
    json.dump(man, open(OUT1 / "figure1_media.json", "w"), ensure_ascii=False, indent=1)
    for k, p in man["panels"].items():
        print(k, p["file"], p["mp4"]["codec"], p["mp4"]["bytes"], "crf", p["mp4"]["crf"], "|", p["webm"], p["webm_info"]["codec"],
              p["webm_info"]["bytes"], "crf", p["webm_info"]["crf"], "|", p["frame_count"], "fr @", p["fps"], "fps", p["duration_s"], "s")


if __name__ == "__main__":
    {"render": render, "encode": encode}[sys.argv[1]]()
