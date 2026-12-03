"""P3/P9 — Export browser assets for the anatomy explorer and MRI inspector.

Frames: the web scene uses the OpenSim ground convention (x anterior, y superior, z right, metres).
  p_ground = M · (p_LPS − o) / 1000,  M rows = (−P, +S, −L) in LPS,  o = registered pelvis-frame origin.
Bones are stored ONCE in their subject body frame (from P4 registration) with the MRI-pose body→ground
transform as node matrix, so motion only updates node matrices. Muscles/soft tissue are stored in ground.
High-resolution scientific meshes are untouched; web meshes are decimated copies whose geometric error
vs. the scientific mesh is measured and recorded in the manifest.
"""
import json, os, shutil, time, zlib, colorsys
from pathlib import Path
import numpy as np
import nibabel as nib
import pandas as pd
import trimesh
from PIL import Image

from mimdt import ROOT
from mimdt.anatomy import load_mapping, structures, TISSUE_COLORS
from mimdt.geometry import LPS_TO_RAS, apply
from mimdt.io_medical import labels_on_reference_grid
from mimdt import meshing as M

PROC = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2" / "processed_v1"
WM = Path(os.environ["MIMDT_WORK"]) / "meshes"
WEB = ROOT / "web" / "public" / "demo-data"
MET = ROOT / "results" / "metrics"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
BONE_BODY = {"pelvis": "pelvis", "femur": "femur_r", "tibia": "tibia_r", "fibula": "tibia_r", "patella": "patella_r",
             "talus": "talus_r", "calcaneus": "calcn_r"}
BUDGET = {"reference": 160_000, "predicted": 110_000}
MUSCLE_PALETTE = ["#b5483f", "#c0634f", "#a33b3b", "#c97a5d", "#9e4a44", "#b85a4a", "#d08a6a", "#a85048", "#bf6d5b", "#93413d"]


def color_for(s, i):
    if s.tissue == "muscle":
        return "#d9534f" if s.canonical_id == "vastus_lateralis" else MUSCLE_PALETTE[i % len(MUSCLE_PALETTE)]
    return TISSUE_COLORS[s.tissue]


def to_ground(V_lps, o):
    return (V_lps - o) @ M_LPS2G.T / 1000.0


def body_frames(reg, o):
    """Subject body frames: body(m, subject scale) -> ground (m) in the MRI pose."""
    out = {}
    for b, v in reg["bodies"].items():
        T = np.array(v["T_body_m_to_LPS_mm"]); s = v["scale_mm_per_m"]; R = T[:3, :3] / s; t = T[:3, 3]
        G = np.eye(4); G[:3, :3] = M_LPS2G @ R; G[:3, 3] = M_LPS2G @ (t - o) / 1000.0
        out[b] = {"T_body_to_ground": G, "R_lps": R, "t_lps": t, "scale": s}
    return out


def decimate_to(poly, n_target):
    n = poly.GetNumberOfPolys()
    if n <= n_target:
        return poly, 0.0
    red = 1.0 - n_target / n
    return M.decimate(poly, red), red


def export_repr(rep, structs, frames, o, out_glb):
    rows, polys = [], {}
    for s in structs:
        p = WM / rep / f"{s.canonical_id}.vtp"
        if p.exists():
            polys[s.canonical_id] = M.read_vtp(p, triangulate=False)
    areas = {k: M.mesh_quality(v)["area_mm2"] for k, v in polys.items()}
    tot = sum(areas.values())
    scene = trimesh.Scene()
    for i, s in enumerate(structs):
        if s.canonical_id not in polys:
            continue
        full = polys[s.canonical_id]
        n_t = max(300, int(BUDGET[rep] * areas[s.canonical_id] / tot))
        dec, red = decimate_to(full, n_t)
        err = M.surface_distance(full, dec, n=4000) if red > 0 else {"mean_mm": 0.0, "hd95_mm": 0.0}
        V, F = M.poly_arrays(dec)
        body = BONE_BODY.get(s.canonical_id) if s.tissue == "bone" else None
        if body and body in frames:
            fr = frames[body]
            Vb = (V - fr["t_lps"]) @ fr["R_lps"] / 1000.0  # LPS mm -> subject body frame (m)
            mesh = trimesh.Trimesh(Vb.astype(np.float32), F, process=False)
            scene.add_geometry(mesh, node_name=s.canonical_id, geom_name=s.canonical_id, transform=fr["T_body_to_ground"])
        else:
            mesh = trimesh.Trimesh(to_ground(V, o).astype(np.float32), F, process=False)
            scene.add_geometry(mesh, node_name=s.canonical_id, geom_name=s.canonical_id)
        rows.append({"id": s.canonical_id, "faces_web": int(len(F)), "faces_full": int(full.GetNumberOfPolys()),
                     "decimation_reduction": round(red, 4), "web_vs_full_mean_mm": round(err["mean_mm"], 3),
                     "web_vs_full_hd95_mm": round(err["hd95_mm"], 3), "body": body})
    glb = scene.export(file_type="glb")
    out_glb.write_bytes(glb)
    return rows


def norm8(x):
    lo, hi = np.percentile(x[x > 0], [0.5, 99.7]) if (x > 0).any() else (0, 1)
    return (np.clip((x - lo) / (hi - lo + 1e-6), 0, 1) * 255).astype(np.uint8)


def main():
    t0 = time.time()
    (WEB / "anatomy").mkdir(parents=True, exist_ok=True); (WEB / "mri").mkdir(parents=True, exist_ok=True)
    (WEB / "metrics").mkdir(parents=True, exist_ok=True)
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    frames = body_frames(reg, o)
    mapping = load_mapping()
    structs = structures(mapping)
    qa = pd.read_csv(MET / "mesh_qa.csv")
    bench = pd.read_csv(MET / "segmentation_benchmark.csv")
    bw = bench[bench.variant == "w"].set_index("structure")
    rows_ref = export_repr("reference", structs, frames, o, WEB / "anatomy" / "reference.glb")
    pred_structs = [s for s in mapping if s.musclemap_label and s.role in ("structure", "eval_group")]
    rows_pred = export_repr("predicted", pred_structs, frames, o, WEB / "anatomy" / "predicted.glb")
    rp = {r["id"]: r for r in rows_pred}
    sinfo = []
    for i, s in enumerate([*structs, *[p for p in pred_structs if p.role == "eval_group" or p.canonical_id == "plantaris"]]):
        q = qa[(qa["repr"] == "reference") & (qa.structure == s.canonical_id)]
        qp = qa[(qa["repr"] == "predicted") & (qa.structure == s.canonical_id)]
        d = {"id": s.canonical_id, "name": s.name, "tissue": s.tissue, "side": s.side, "role": s.role, "color": color_for(s, i),
             "opensim": s.opensim, "musclemap_label": s.musclemap_label, "mapping": s.mm_mapping, "notes": s.notes,
             "in_reference_glb": any(r["id"] == s.canonical_id for r in rows_ref), "in_predicted_glb": s.canonical_id in rp,
             "provenance_reference": "published_reference (labels) + image_derived (MIM-DT surface reconstruction)",
             "provenance_predicted": "model_inferred (MuscleMap v1.4) + image_derived surface"}
        if len(q):
            q = q.iloc[0]
            d.update(volume_ml=round(float(q.volume_ml), 2), area_cm2=round(float(q.area_mm2) / 100, 1),
                     to_published_stl_mean_mm=None if pd.isna(q.get("to_stl_mean_mm")) else round(float(q.to_stl_mean_mm), 3),
                     watertight=bool(q.watertight), components=int(q.connected_components))
        if len(qp):
            d["predicted_volume_ml"] = round(float(qp.iloc[0].volume_ml), 2)
        if s.canonical_id in bw.index:
            b = bw.loc[s.canonical_id]
            d.update(dice=round(float(b.dice), 4), hd95_mm=None if pd.isna(b.hd95_mm) else round(float(b.hd95_mm), 2),
                     assd_mm=None if pd.isna(b.assd_mm) else round(float(b.assd_mm), 2))
        sinfo.append(d)

    # ---- MRI slices + overlays (indexed PNG: palette index = structure index + 1) ----
    img = nib.load(str(PROC / "mri" / "t1_dixon_w.nii.gz"))
    I = np.asanyarray(img.dataobj).astype(np.float32)
    A = LPS_TO_RAS @ img.affine
    lay = np.asanyarray(nib.load(str(PROC / "ref" / "ref_structures_layered.nii.gz")).dataobj)
    meta = json.load(open(PROC / "ref" / "ref_structures_layered.json"))
    pred, _ = labels_on_reference_grid(PROC / "pred" / "w_dseg.nii.gz", PROC / "mri" / "t1_dixon_w.nii.gz")
    evals = [s for s in mapping if s.evaluable]
    eval_idx = {s.canonical_id: k + 1 for k, s in enumerate(evals)}
    seg2id = {seg.strip(): s.canonical_id for s in mapping if s.role == "structure" for seg in s.ref_segments}
    REF = np.zeros(I.shape, np.uint8); PRED = np.zeros(I.shape, np.uint8)
    for s in evals:
        for seg in s.ref_segments:
            cid = seg2id[seg.strip()]
            REF[lay[..., meta["layer_of"][cid]] == meta["labels"][cid]] = eval_idx[s.canonical_id]
        PRED[pred == s.musclemap_label] = eval_idx[s.canonical_id]
    ERR = np.zeros(I.shape, np.uint8)       # 1 agree, 2 pred-only (FP), 3 ref-only (FN), 4 label confusion
    ERR[(REF > 0) & (REF == PRED)] = 1; ERR[(PRED > 0) & (REF == 0)] = 2; ERR[(REF > 0) & (PRED == 0)] = 3
    ERR[(REF > 0) & (PRED > 0) & (REF != PRED)] = 4
    pal = [0, 0, 0]
    for s in evals:
        c = next((x["color"] for x in sinfo if x["id"] == s.canonical_id), "#888888").lstrip("#")
        h = zlib.crc32(s.canonical_id.encode()) % 360  # deterministic
        rgb = np.array(trimesh.visual.color.hex_to_rgba(c)[:3]) if s.tissue == "bone" else \
            (np.array(colorsys.hsv_to_rgb(h / 360, 0.65, 0.95)) * 255).astype(int)
        pal += [int(x) for x in rgb]
    pal += [0, 0, 0] * (256 - len(pal) // 3)
    errpal = [0, 0, 0, 60, 180, 75, 245, 130, 48, 0, 130, 200, 230, 25, 75] + [0, 0, 0] * 251
    # voxel axes: identify which voxel axis is L-R, A-P, S-I
    ax = {int(np.argmax(np.abs(A[:3, k]))): k for k in range(3)}  # LPS axis -> voxel axis
    sp = np.linalg.norm(A[:3, :3], axis=0)
    def plane(vol, view, idx):
        # return 2-D array with rows top->bottom, cols left->right in radiological display convention
        kL, kP, kS = ax[0], ax[1], ax[2]
        if view == "axial":     # rows: anterior->posterior, cols: patient right->left (viewer from feet)
            sl = np.take(vol, idx, axis=kS); order = sorted([kL, kP]); a2 = {k: i for i, k in enumerate(order)}
            sl = np.transpose(sl, (a2[kP], a2[kL]))
            if A[1, kP] < 0: sl = sl[::-1]
            if A[0, kL] < 0: sl = sl[:, ::-1]  # screen-left = patient right
            return sl, (sp[kP], sp[kL])
        if view == "coronal":   # rows: superior->inferior, cols: right->left
            sl = np.take(vol, idx, axis=kP); order = sorted([kL, kS]); a2 = {k: i for i, k in enumerate(order)}
            sl = np.transpose(sl, (a2[kS], a2[kL]))
            if A[2, kS] > 0: sl = sl[::-1]
            if A[0, kL] < 0: sl = sl[:, ::-1]  # screen-left = patient right
            return sl, (sp[kS], sp[kL])
        # sagittal: rows superior->inferior, cols anterior->posterior
        sl = np.take(vol, idx, axis=kL); order = sorted([kP, kS]); a2 = {k: i for i, k in enumerate(order)}
        sl = np.transpose(sl, (a2[kS], a2[kP]))
        if A[2, kS] > 0: sl = sl[::-1]
        if A[1, kP] < 0: sl = sl[:, ::-1]
        return sl, (sp[kS], sp[kP])
    I8 = norm8(I)
    mri = {"views": {}, "structures": [{"index": eval_idx[s.canonical_id], "id": s.canonical_id, "name": s.name,
                                        "rgb": pal[3 * eval_idx[s.canonical_id]: 3 * eval_idx[s.canonical_id] + 3]} for s in evals],
           "error_legend": {"1": "agree", "2": "prediction only (FP)", "3": "reference only (FN)", "4": "label confusion"},
           "source": "T1 VIBE Dixon water (UM dataset, CC0); reference = published segmentation; prediction = MuscleMap v1.4"}
    fg = np.argwhere(REF > 0)
    nslices = {"axial": 18, "coronal": 8, "sagittal": 8}
    for view, n in nslices.items():
        k = {"axial": ax[2], "coronal": ax[1], "sagittal": ax[0]}[view]
        lo, hi = fg[:, k].min(), fg[:, k].max()
        idxs = np.linspace(lo + 0.04 * (hi - lo), hi - 0.04 * (hi - lo), n).round().astype(int)
        # common crop window = bounding box of the limb (image foreground) over the exported slices
        fgm = np.zeros_like(plane(I8, view, idxs[0])[0], bool)
        for idx in idxs:
            fgm |= plane(I8, view, idx)[0] > 25
        rr, cc = np.where(fgm)
        r0, r1 = max(rr.min() - 8, 0), min(rr.max() + 9, fgm.shape[0]); c0, c1 = max(cc.min() - 8, 0), min(cc.max() + 9, fgm.shape[1])
        crop = lambda a: a[r0:r1, c0:c1]
        items = []
        for j, idx in enumerate(idxs):
            base = f"mri/{view}_{j:02d}"
            g, (sr, sc) = plane(I8, view, idx); g = crop(g)
            Image.fromarray(np.ascontiguousarray(g)).save(WEB / f"{base}_img.png", optimize=True)
            for name, vol, pl in [("ref", REF, pal), ("pred", PRED, pal), ("err", ERR, errpal)]:
                L, _ = plane(vol, view, idx); L = crop(L)
                im = Image.fromarray(np.ascontiguousarray(L)); im.putpalette(pl)  # L -> P, pixel values kept as indices
                im.save(WEB / f"{base}_{name}.png", optimize=True, transparency=0)
            pos_mm = float(apply(A, np.array([[idx if q == k else 0 for q in range(3)]]))[0][{"axial": 2, "coronal": 1, "sagittal": 0}[view]])
            items.append({"img": f"{base}_img.png", "ref": f"{base}_ref.png", "pred": f"{base}_pred.png", "err": f"{base}_err.png",
                          "voxel_index": int(idx), "position_mm": round(pos_mm, 1)})
        mri["views"][view] = {"slices": items, "pixel_spacing_mm": [float(sr), float(sc)], "shape": list(g.shape), "crop_rows_cols": [int(r0), int(r1), int(c0), int(c1)],
                              "orientation": {"axial": "rows anterior→posterior, columns patient right→left",
                                              "coronal": "rows superior→inferior, columns patient right→left",
                                              "sagittal": "rows superior→inferior, columns anterior→posterior"}[view]}
    # ---- metrics files for download ----
    for f in ["segmentation_benchmark.csv", "segmentation_summary.json", "mesh_qa.csv", "mesh_summary.json",
              "segmentation_benchmark_v0_sagittal_storage_FAILED.csv"]:
        if (MET / f).exists():
            shutil.copy(MET / f, WEB / "metrics" / f)
    anat = {"frame": "OpenSim ground convention: x anterior, y superior, z right; metres; origin = registered pelvis origin (MRI pose)",
            "M_LPS_to_ground": M_LPS2G.tolist(), "origin_lps_mm": o.round(3).tolist(),
            "glb": {"reference": "anatomy/reference.glb", "predicted": "anatomy/predicted.glb"},
            "bone_bodies": {k: v for k, v in BONE_BODY.items()},
            "body_to_ground_mri_pose": {b: f["T_body_to_ground"].round(6).tolist() for b, f in frames.items()},
            "structures": sinfo, "web_mesh_stats": {"reference": rows_ref, "predicted": rows_pred},
            "triangles": {"reference": int(sum(r["faces_web"] for r in rows_ref)), "predicted": int(sum(r["faces_web"] for r in rows_pred))}}
    json.dump(anat, open(WEB / "anatomy" / "anatomy.json", "w"), indent=1)
    json.dump(mri, open(WEB / "mri" / "mri.json", "w"), indent=1)
    print("triangles", anat["triangles"], "runtime", round(time.time() - t0, 1), "s")
    print("max web-vs-full mean err (mm):", max(r["web_vs_full_mean_mm"] for r in rows_ref))


if __name__ == "__main__":
    main()
