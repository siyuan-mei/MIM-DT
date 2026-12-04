"""P3b — Export indexed (semantic) label rasters for the web MRI slice viewer.

The RGBA overlays written by scripts/06_export_web_anatomy.py (<view>_<ii>_{ref,pred}.png) cannot
identify a structure by colour: several structures share one display RGB (all bones; some hue
collisions). This script writes, for every displayed slice, a grayscale raster whose pixel value is
the structure index used in mri.json `structures[].index` (0 = background):

    web/public/demo-data/mri/<view>_<ii>_ref_lab.png   (published reference segmentation, UM CC0)
    web/public/demo-data/mri/<view>_<ii>_pred_lab.png  (MuscleMap v1.4 prediction)

Label volumes, slicing, crop, orientation, flips and pixel size reproduce script 06 exactly:
REF/PRED are rebuilt with the same code, the slice voxel indices and crop windows are re-derived and
asserted equal to those stored in mri.json, and every raster is checked pixel-by-pixel against the
existing overlay (alpha == 0 <=> label 0; otherwise rgb(structures[label]) == overlay RGB).
The existing overlay PNGs and the source data are only read. mri.json gains per-slice keys
`ref_lab`/`pred_lab` and a top-level `label_rasters` object; all existing keys are kept unchanged.

Run inside $SIF_IMG on a compute node:  python scripts/06b_export_mri_label_rasters.py
"""
import json, os, sys
from pathlib import Path
import numpy as np
import nibabel as nib
from PIL import Image

from mimdt import ROOT
from mimdt.anatomy import load_mapping
from mimdt.geometry import LPS_TO_RAS
from mimdt.io_medical import labels_on_reference_grid

PROC_REL = "MIMDT_UM_5T6TZ7_v1.2/processed_v1"
PROC = Path(os.environ["MIMDT_DATA"]) / PROC_REL
WEB = ROOT / "web" / "public" / "demo-data"
MRI_JSON = WEB / "mri" / "mri.json"
NSLICES = {"axial": 18, "coronal": 8, "sagittal": 8}   # as in script 06


def norm8(x):  # identical to script 06 (used only to re-derive the crop window)
    lo, hi = np.percentile(x[x > 0], [0.5, 99.7]) if (x > 0).any() else (0, 1)
    return (np.clip((x - lo) / (hi - lo + 1e-6), 0, 1) * 255).astype(np.uint8)


def build_volumes(mapping, shape):
    """REF/PRED label volumes in the structures[].index space, built exactly as in script 06."""
    lay = np.asanyarray(nib.load(str(PROC / "ref" / "ref_structures_layered.nii.gz")).dataobj)
    meta = json.load(open(PROC / "ref" / "ref_structures_layered.json"))
    pred, _ = labels_on_reference_grid(PROC / "pred" / "w_dseg.nii.gz", PROC / "mri" / "t1_dixon_w.nii.gz")
    evals = [s for s in mapping if s.evaluable]
    eval_idx = {s.canonical_id: k + 1 for k, s in enumerate(evals)}
    seg2id = {seg.strip(): s.canonical_id for s in mapping if s.role == "structure" for seg in s.ref_segments}
    REF = np.zeros(shape, np.uint16); PRED = np.zeros(shape, np.uint16)
    for s in evals:  # same order => same overwrite semantics as script 06
        for seg in s.ref_segments:
            cid = seg2id[seg.strip()]
            REF[lay[..., meta["layer_of"][cid]] == meta["labels"][cid]] = eval_idx[s.canonical_id]
        PRED[pred == s.musclemap_label] = eval_idx[s.canonical_id]
    pred_map = {}
    for s in evals:
        pred_map.setdefault(str(s.musclemap_label), []).append(eval_idx[s.canonical_id])
    unmapped = sorted(int(v) for v in np.unique(pred) if v != 0 and str(int(v)) not in pred_map)
    return REF, PRED, evals, eval_idx, pred_map, unmapped


def make_plane(A):
    ax = {int(np.argmax(np.abs(A[:3, k]))): k for k in range(3)}  # LPS axis -> voxel axis
    sp = np.linalg.norm(A[:3, :3], axis=0)

    def plane(vol, view, idx):  # verbatim from script 06
        kL, kP, kS = ax[0], ax[1], ax[2]
        if view == "axial":
            sl = np.take(vol, idx, axis=kS); order = sorted([kL, kP]); a2 = {k: i for i, k in enumerate(order)}
            sl = np.transpose(sl, (a2[kP], a2[kL]))
            if A[1, kP] < 0: sl = sl[::-1]
            if A[0, kL] < 0: sl = sl[:, ::-1]
            return sl, (sp[kP], sp[kL])
        if view == "coronal":
            sl = np.take(vol, idx, axis=kP); order = sorted([kL, kS]); a2 = {k: i for i, k in enumerate(order)}
            sl = np.transpose(sl, (a2[kS], a2[kL]))
            if A[2, kS] > 0: sl = sl[::-1]
            if A[0, kL] < 0: sl = sl[:, ::-1]
            return sl, (sp[kS], sp[kL])
        sl = np.take(vol, idx, axis=kL); order = sorted([kP, kS]); a2 = {k: i for i, k in enumerate(order)}
        sl = np.transpose(sl, (a2[kS], a2[kP]))
        if A[2, kS] > 0: sl = sl[::-1]
        if A[1, kP] < 0: sl = sl[:, ::-1]
        return sl, (sp[kS], sp[kP])
    return plane, ax


def save_raster(L, path, bits):
    L = np.ascontiguousarray(L)
    im = Image.fromarray(L.astype(np.uint8), mode="L") if bits == 8 else Image.fromarray(L.astype(np.uint16), mode="I;16")
    im.save(path, optimize=True)
    back = np.asarray(Image.open(path))
    assert back.shape == L.shape and np.array_equal(back.astype(np.int64), L.astype(np.int64)), f"round-trip failed {path}"


def compare(L, overlay_path, rgb_of):
    """Mismatch counts between label raster L and the existing RGBA overlay (decoded as a browser would)."""
    ov = np.asarray(Image.open(overlay_path).convert("RGBA")).astype(np.int64)
    assert ov.shape[:2] == L.shape, (overlay_path, ov.shape, L.shape)
    a = ov[..., 3] > 0
    lab_rgb = rgb_of[L]                                      # (H, W, 3), background row = -1
    return {"alpha_pos_label0": int((a & (L == 0)).sum()),
            "alpha0_label_pos": int((~a & (L > 0)).sum()),
            "rgb_mismatch": int((a & (L > 0) & np.any(lab_rgb != ov[..., :3], axis=-1)).sum()),
            "fg_pixels": int((L > 0).sum())}


def main():
    m = json.load(open(MRI_JSON))
    img = nib.load(str(PROC / "mri" / "t1_dixon_w.nii.gz"))
    I = np.asanyarray(img.dataobj).astype(np.float32)
    A = LPS_TO_RAS @ img.affine
    mapping = load_mapping()
    REF, PRED, evals, eval_idx, pred_map, unmapped = build_volumes(mapping, I.shape)

    # structures[] must be the same index space as the current mapping
    js = {s["index"]: s for s in m["structures"]}
    assert [(s["index"], s["id"]) for s in m["structures"]] == [(eval_idx[s.canonical_id], s.canonical_id) for s in evals], \
        "mri.json structures[] differ from configs/anatomy_mapping.csv evaluable order"
    nmax = max(js)
    bits = 8 if max(nmax, int(REF.max()), int(PRED.max())) < 256 else 16
    rgb_of = np.full((nmax + 1, 3), -1, np.int64)
    for k, s in js.items():
        rgb_of[k] = s["rgb"]

    plane, ax = make_plane(A)
    I8 = norm8(I)
    fg = np.argwhere(REF > 0)
    totals = {"ref": {}, "pred": {}}
    per_slice_bad = []
    written, nbytes = 0, 0
    best = {}   # (structure index) -> (pixel count, view, slice, L) for ref example search
    for view, n in NSLICES.items():
        V = m["views"][view]
        k = {"axial": ax[2], "coronal": ax[1], "sagittal": ax[0]}[view]
        lo, hi = fg[:, k].min(), fg[:, k].max()
        idxs = np.linspace(lo + 0.04 * (hi - lo), hi - 0.04 * (hi - lo), n).round().astype(int)
        fgm = np.zeros_like(plane(I8, view, idxs[0])[0], bool)
        for idx in idxs:
            fgm |= plane(I8, view, idx)[0] > 25
        rr, cc = np.where(fgm)
        r0, r1 = max(rr.min() - 8, 0), min(rr.max() + 9, fgm.shape[0]); c0, c1 = max(cc.min() - 8, 0), min(cc.max() + 9, fgm.shape[1])
        assert [int(i) for i in idxs] == [s["voxel_index"] for s in V["slices"]], f"{view}: slice indices differ from mri.json"
        assert [int(r0), int(r1), int(c0), int(c1)] == V["crop_rows_cols"], f"{view}: crop differs from mri.json"
        for j, (idx, item) in enumerate(zip(idxs, V["slices"])):
            for name, vol in (("ref", REF), ("pred", PRED)):
                L = plane(vol, view, idx)[0][r0:r1, c0:c1]
                assert list(L.shape) == V["shape"], f"{view} {j}: shape {L.shape} != {V['shape']}"
                rel = item[name][: -len(".png")] + "_lab.png"          # mri/<view>_<ii>_<name>_lab.png
                out = WEB / rel
                save_raster(L, out, bits)
                written += 1; nbytes += out.stat().st_size
                item[f"{name}_lab"] = rel
                c = compare(L, WEB / item[name], rgb_of)
                for kk, vv in c.items():
                    totals[name][kk] = totals[name].get(kk, 0) + vv
                if c["alpha_pos_label0"] or c["alpha0_label_pos"] or c["rgb_mismatch"]:
                    per_slice_bad.append((view, j, name, c))
                if name == "ref":
                    for lab, cnt in zip(*np.unique(L[L > 0], return_counts=True)):
                        if cnt > best.get(int(lab), (0,))[0]:
                            best[int(lab)] = (int(cnt), view, j, L.copy())

    # structures whose display RGB is shared with another structure, with one interior ref pixel each
    from scipy.ndimage import distance_transform_edt
    groups = {}
    for s in m["structures"]:
        groups.setdefault(tuple(s["rgb"]), []).append(s)
    shared = []
    for rgb, ss in groups.items():
        if len(ss) < 2:
            continue
        ex = []
        for s in ss:
            if s["index"] not in best:
                ex.append({"index": s["index"], "id": s["id"], "ref_example": None}); continue
            cnt, view, j, L = best[s["index"]]
            d = distance_transform_edt(L == s["index"])
            y, x = np.unravel_index(int(np.argmax(d)), d.shape)
            ex.append({"index": s["index"], "id": s["id"],
                       "ref_example": {"view": view, "slice": j, "x": int(x), "y": int(y), "pixels_in_slice": cnt}})
        shared.append({"rgb": list(rgb), "structures": ex})

    m["label_rasters"] = {
        "description": "Per-slice indexed label rasters: pixel value = structures[].index (0 = background); "
                       "pixel-aligned with the img/ref/pred PNGs of the same slice (same shape, crop, orientation). "
                       "Use these, not overlay RGB, to identify structures (several structures share a display RGB).",
        "keys": {"ref_lab": "published reference segmentation", "pred_lab": "MuscleMap v1.4 prediction"},
        "encoding": {"format": "PNG grayscale", "bit_depth": bits, "background": 0,
                     "index_to_structure": "structures[].index"},
        "source": {"image_grid": f"$MIMDT_DATA/{PROC_REL}/mri/t1_dixon_w.nii.gz",
                   "reference": f"$MIMDT_DATA/{PROC_REL}/ref/ref_structures_layered.nii.gz (+ .json layer/label map); "
                                "ref segments mapped to structures[].index via configs/anatomy_mapping.csv (ref_segment column)",
                   "prediction": f"$MIMDT_DATA/{PROC_REL}/pred/w_dseg.nii.gz (nearest-neighbour onto image grid); "
                                 "MuscleMap labels mapped to structures[].index via configs/anatomy_mapping.csv (musclemap_label column)",
                   "pred_musclemap_label_to_index": {k: v[-1] for k, v in pred_map.items()},
                   "pred_musclemap_labels_not_shown": unmapped,
                   "license": "UM dataset CC0; MuscleMap prediction derived (already published as pred overlays)"},
        "generator": "scripts/06b_export_mri_label_rasters.py (slicing/crop reproduce scripts/06_export_web_anatomy.py)",
        "verification": {"rule": "overlay alpha==0 <=> label 0; alpha>0 => structures[label].rgb == overlay RGB",
                         "ref": totals["ref"], "pred": totals["pred"]},
        "shared_rgb_structures": shared,
    }
    print(f"wrote {written} rasters, {nbytes} bytes, bit depth {bits}")
    print("verification totals:", json.dumps(totals))
    print("slices with mismatches:", per_slice_bad or "none")
    print("pred MuscleMap label -> index:", json.dumps(pred_map), "| unmapped MuscleMap labels:", unmapped)
    # known case: axial slice 8, pixel (x=116, y=104)
    for name in ("ref", "pred"):
        L = np.asarray(Image.open(WEB / m["views"]["axial"]["slices"][8][f"{name}_lab"]))
        v = int(L[104, 116]); print(f"axial 08 (x=116,y=104) {name}_lab = {v} ->", js[v]["id"] if v else "background")
    print("shared-RGB structures:", json.dumps(shared, indent=1))
    if per_slice_bad:
        sys.exit("verification failed: mri.json NOT updated")
    MRI_JSON.write_text(json.dumps(m, indent=1))   # same formatting as script 06 (json.dump indent=1)
    print("updated", MRI_JSON.relative_to(ROOT))


if __name__ == "__main__":
    main()
