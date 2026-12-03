"""P1 — Ingest and verify the Universiti Malaya lower-limb MRI case.

Steps (all on the original, read-only zips; extraction into job-local $TMPDIR):
  1. DICOM -> NIfTI for every series with dcm2niix (established converter; no reorientation).
  2. Verify each NIfTI against the dataset's stitched NRRD volume: affine relation must be an
     exact signed permutation + integer shift; intensities compared voxel-by-voxel.
  3. Decode Segmentation.seg.nrrd (3 overlapping layers, 67 segments) losslessly, map it onto
     the primary MRI grid (integer index offset verified), measure inter-segment overlaps, and
     cross-check against Segmentation-label.nrrd (65 labels).
  4. Laterality and anatomical-consistency checks in physical LPS coordinates.
  5. Compare reference STL meshes to the labelmap (same LPS space?).
  6. QC overlays (axial / sagittal / coronal).
Outputs: $MIMDT_DATA/MIMDT_UM_5T6TZ7_v1.2/processed_v1/ and results/metrics/ingest_report.json.
"""
import json, os, subprocess, sys, zipfile, glob, shutil, time
from pathlib import Path
import numpy as np
import nibabel as nib
import nrrd
import matplotlib.pyplot as plt

from mimdt import ROOT
from mimdt.geometry import nrrd_affine_lps, LPS_TO_RAS, apply, spacing_from_affine
from mimdt.io_medical import read_slicer_seg
from mimdt.anatomy import load_mapping, structures

DATA = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2"
RAW, PROC = DATA / "raw", DATA / "processed_v1"
TMP = Path(os.environ.get("TMPDIR", "/tmp")) / "mimdt_ingest"
FIG = ROOT / "results" / "figures"
MET = ROOT / "results" / "metrics"

SERIES = {  # key -> (DICOM folder, stitched NRRD in segmentation zip)
    "t1_dixon_w": ("RT T1 SAG VIBE DIXON_W L-LIMB", "108 T1 SAG VIBE DIXON_W L-LIMB.nrrd"),
    "t1_dixon_fs": ("RT T1 VIBE SAG DIXON FS L-LIMB", "106 RT T1 VIBE SAG DIXON FS L-LIMB.nrrd"),
    "t1_dixon_in": ("RT T1 VIBE SAG DIXON_IN", "100 RT T1 VIBE SAG DIXON_IN.nrrd"),
    "t1_dixon_opp": ("RT T1 VIBE SAG DIXON_OPP L-LIMB", "107 T1 VIBE SAG DIXON_OPP L-LIMB.nrrd"),
    "t1_dixon_f": ("RT T1 VIBE SAG DIXON_F", "103 RT T1 VIBE SAG DIXON_F.nrrd"),
    "t2_spc": ("RT T2 SPC SAG L-LIMB", "104 RT T2 SPC SAG L-LIMB.nrrd"),
    "t2_fs_spc": ("RT T2 FS SPC SAG L-LIMB", "105 RT T2 FS SPC SAG L-LIMB.nrrd"),
}
PRIMARY = "t1_dixon_w"


def extract():
    TMP.mkdir(parents=True, exist_ok=True)
    for z in ["DICOM.zip", "Final_model_segmentation.zip", "Final_Model_STL_files.zip"]:
        marker = TMP / (z + ".done")
        if not marker.exists():
            with zipfile.ZipFile(RAW / z) as f:
                for n in f.namelist():
                    if n.startswith("/") or ".." in Path(n).parts:
                        raise RuntimeError(f"unsafe zip member {n}")
                f.extractall(TMP)
            marker.touch()


def index_map(A_from, A_to, shape_from):
    """Voxel index map from grid 'from' to grid 'to' (both LPS affines).
    Returns (perm, sign, shift) if it is an exact signed permutation with integer shift."""
    M = np.linalg.inv(A_to) @ A_from
    R = M[:3, :3]
    P = np.round(R)
    ok = np.allclose(R, P, atol=1e-3) and np.allclose(np.abs(P).sum(0), 1) and np.allclose(np.abs(P).sum(1), 1)
    t = M[:3, 3]
    ok_t = np.allclose(t, np.round(t), atol=1e-2)
    return ok and ok_t, P.astype(int), np.round(t).astype(int), float(np.abs(R - P).max()), float(np.abs(t - np.round(t)).max())


def resample_exact(src, A_src, A_dst, shape_dst, fill=0):
    """Map an array onto another grid when the relation is a signed permutation + integer shift."""
    ok, P, t, _, _ = index_map(A_src, A_dst, src.shape)
    assert ok, "grids are not related by an exact index permutation"
    out = np.full(shape_dst, fill, dtype=src.dtype)
    idx = np.indices(src.shape).reshape(3, -1)
    dst = P @ idx + t[:, None]
    valid = np.all((dst >= 0) & (dst < np.array(shape_dst)[:, None]), axis=0)
    out[tuple(dst[:, valid])] = src.reshape(-1)[valid]
    return out, int((~valid).sum())


def main():
    t0 = time.time()
    PROC.mkdir(parents=True, exist_ok=True); (PROC / "mri").mkdir(exist_ok=True); (PROC / "ref").mkdir(exist_ok=True)
    FIG.mkdir(parents=True, exist_ok=True); MET.mkdir(parents=True, exist_ok=True)
    extract()
    segdir = TMP / "Final model segmentation"
    rep = {"dataset": "10.22452/RD/5T6TZ7 v1.2", "series": {}}

    # ---- 1+2: DICOM conversion and verification against stitched NRRD ----
    for key, (dcmdir, nrrdname) in SERIES.items():
        out = TMP / "nii" / key
        out.mkdir(parents=True, exist_ok=True)
        dcm = TMP / "DICOM" / dcmdir
        n_dcm = len(list(dcm.glob("*.dcm")))
        cmd = ["dcm2niix", "-z", "y", "-b", "y", "-ba", "y", "-f", key, "-o", str(out), str(dcm)]
        res = subprocess.run(cmd, capture_output=True, text=True)
        niis = sorted(out.glob(f"{key}*.nii.gz"))
        info = {"dicom_folder": dcmdir, "n_dicom_files": n_dcm, "dcm2niix_returncode": res.returncode,
                "dcm2niix_outputs": [p.name for p in niis], "dcm2niix_warnings": [l for l in res.stdout.splitlines() if "Warning" in l][:10]}
        if not niis:
            info["status"] = "conversion_failed"; rep["series"][key] = info; continue
        nii = nib.load(str(niis[0]))
        vol = np.asanyarray(nii.dataobj)
        A_nii_lps = LPS_TO_RAS @ nii.affine
        side = json.load(open(str(niis[0]).replace(".nii.gz", ".json")))
        info.update(shape=list(vol.shape), spacing_mm=spacing_from_affine(A_nii_lps).round(4).tolist(),
                    affine_lps=A_nii_lps.round(5).tolist(),
                    sidecar={k: side.get(k) for k in ["SeriesDescription", "ProtocolName", "MagneticFieldStrength", "Manufacturer",
                                                       "ManufacturersModelName", "SliceThickness", "RepetitionTime", "EchoTime",
                                                       "FlipAngle", "ImageType", "BodyPartExamined", "PatientPosition"]})
        ndata, nh = nrrd.read(str(segdir / nrrdname))
        A_n = nrrd_affine_lps(nh)
        ok, P, t, rerr, terr = index_map(A_nii_lps, A_n, vol.shape)
        info["nrrd"] = {"file": nrrdname, "shape": list(ndata.shape), "affine_lps": A_n.round(5).tolist(),
                        "exact_index_relation": bool(ok), "perm": P.tolist(), "shift": t.tolist(),
                        "rot_residual": rerr, "shift_residual_vox": terr}
        if ok:
            mapped, n_out = resample_exact(vol, A_nii_lps, A_n, ndata.shape)
            cover = np.zeros(ndata.shape, bool); cover_src = np.ones(vol.shape, bool)
            cover, _ = resample_exact(cover_src, A_nii_lps, A_n, ndata.shape, fill=False)
            diff = (mapped.astype(np.int64) - ndata.astype(np.int64))[cover]
            info["nrrd"].update(voxels_outside=n_out, overlap_voxels=int(cover.sum()),
                                identical_fraction=float((diff == 0).mean()), max_abs_diff=int(np.abs(diff).max()))
        dst = PROC / "mri" / f"{key}.nii.gz"
        shutil.copy(niis[0], dst); shutil.copy(str(niis[0]).replace(".nii.gz", ".json"), PROC / "mri" / f"{key}.json")
        info["status"] = "ok"
        rep["series"][key] = info
        print(key, info["shape"], info["spacing_mm"], "nrrd-exact" if ok else "nrrd-MISMATCH", info["nrrd"].get("identical_fraction"))

    # primary grid
    prim = nib.load(str(PROC / "mri" / f"{PRIMARY}.nii.gz"))
    A_p = LPS_TO_RAS @ prim.affine
    shp = prim.shape[:3]
    img = np.asanyarray(prim.dataobj).astype(np.float32)

    # ---- 3: reference segmentation ----
    segs, A_s, sh = read_slicer_seg(segdir / "Segmentation.seg.nrrd")
    lab, lh = nrrd.read(str(segdir / "Segmentation-label.nrrd"))
    A_l = nrrd_affine_lps(lh)
    ok_s, Ps, ts, *_ = index_map(A_s, A_p, segs[next(iter(segs))].shape)
    ok_l, Pl, tl, *_ = index_map(A_l, A_p, lab.shape)
    rep["reference"] = {"seg_nrrd_segments": len(segs), "seg_nrrd_layers": int(sh["sizes"][0]) if len(sh["sizes"]) == 4 else 1,
                        "seg_to_primary_exact": bool(ok_s), "seg_shift": ts.tolist(), "label_to_primary_exact": bool(ok_l),
                        "label_shift": tl.tolist()}
    mapping = load_mapping()
    structs = structures(mapping)
    # lossless: one bit per structure packed as layered uint8 volumes (keep Slicer's 3 layers)
    canon = {}
    lost = {}
    for s in structs:
        m = np.zeros(shp, bool)
        for segname in s.ref_segments:
            src = segs[segname.strip()]
            mm, nout = resample_exact(src, A_s, A_p, shp, fill=False)
            lost[segname.strip()] = int(src.sum() - mm.sum())
            m |= mm
        canon[s.canonical_id] = m
    names = [s.canonical_id for s in structs]
    used = set(x.strip() for s in structs for x in s.ref_segments)
    rep["reference"]["segments_not_in_mapping"] = sorted(set(segs) - used)
    rep["reference"]["voxels_lost_outside_primary_grid"] = {k: v for k, v in lost.items() if v}
    # overlaps
    stack_count = np.zeros(shp, np.uint8)
    for m in canon.values():
        stack_count += m
    ov = {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            n = int((canon[a] & canon[b]).sum())
            if n:
                ov[f"{a}|{b}"] = n
    rep["reference"]["overlap_voxels_total"] = int((stack_count > 1).sum())
    rep["reference"]["overlapping_pairs"] = dict(sorted(ov.items(), key=lambda kv: -kv[1])[:30])
    # layered lossless storage: greedy assignment of structures to layers without overlap
    layers, layer_of = [], {}
    for n in names:
        for li, L in enumerate(layers):
            if not (L > 0)[canon[n]].any():
                L[canon[n]] = names.index(n) + 1; layer_of[n] = li; break
        else:
            L = np.zeros(shp, np.uint8); L[canon[n]] = names.index(n) + 1; layers.append(L); layer_of[n] = len(layers) - 1
    lay = np.stack(layers, -1)
    ni = nib.Nifti1Image(lay, prim.affine); ni.set_qform(prim.affine, 1); ni.set_sform(prim.affine, 1)
    nib.save(ni, str(PROC / "ref" / "ref_structures_layered.nii.gz"))
    json.dump({"labels": {n: names.index(n) + 1 for n in names}, "layer_of": layer_of, "n_layers": len(layers),
               "source": "Segmentation.seg.nrrd (lossless; one value per structure, overlap resolved by layers)"},
              open(PROC / "ref" / "ref_structures_layered.json", "w"), indent=1)
    # flat labelmap for visualization (priority: first-assigned layer wins)
    flat = layers[0].copy()
    for L in layers[1:]:
        flat[(flat == 0) & (L > 0)] = L[(flat == 0) & (L > 0)]
    ni = nib.Nifti1Image(flat, prim.affine); ni.set_qform(prim.affine, 1); ni.set_sform(prim.affine, 1)
    nib.save(ni, str(PROC / "ref" / "ref_structures_flat.nii.gz"))
    # cross-check with Segmentation-label.nrrd
    labp, _ = resample_exact(lab, A_l, A_p, shp)
    ctbl = {}
    for line in open(segdir / "Segmentation-label_ColorTable.ctbl"):
        if line.startswith("#") or not line.strip():
            continue
        v, nm = line.split()[:2]
        ctbl[int(v)] = nm
    xc = {}
    for s in structs:
        if s.ref_labels:
            lm = np.isin(labp, s.ref_labels)
            m = canon[s.canonical_id]
            inter = (lm & m).sum()
            xc[s.canonical_id] = round(float(2 * inter / max(lm.sum() + m.sum(), 1)), 5)
    rep["reference"]["labelmap_vs_segnrrd_dice"] = xc
    rep["reference"]["labelmap_colortable"] = ctbl

    # ---- 4: laterality / anatomical consistency (LPS mm) ----
    def centroid(cid):
        idx = np.argwhere(canon[cid])
        return apply(A_p, idx.mean(0))
    c = {k: centroid(k) for k in ["femur", "tibia", "fibula", "patella", "pelvis", "calcaneus"]}
    rep["laterality"] = {k: v.round(2).tolist() for k, v in c.items()}
    checks = {
        "fibula_lateral_to_tibia_(right => more negative L)": bool(c["fibula"][0] < c["tibia"][0]),
        "patella_anterior_to_femur_(smaller P)": bool(c["patella"][1] < c["femur"][1]),
        "pelvis_superior_to_femur": bool(c["pelvis"][2] > c["femur"][2]),
        "calcaneus_inferior_to_tibia": bool(c["calcaneus"][2] < c["tibia"][2]),
        "femur_on_patient_right_(L<0 relative to pelvis midline unknown)": bool(c["femur"][0] < 0),
        "dicom_patient_position": rep["series"][PRIMARY]["sidecar"].get("PatientPosition"),
    }
    rep["laterality"]["checks"] = checks
    # ---- 5: reference STL vs labelmap (coordinate space) ----
    try:
        import trimesh
        stl = trimesh.load(str(TMP / "Final Model STL files" / "Segmentation_Bone_Femur.stl"))
        idx = np.argwhere(canon["femur"])
        pts = apply(A_p, idx)
        rep["stl_check"] = {"stl_header_space": open(TMP / "Final Model STL files" / "Segmentation_Bone_Femur.stl", "rb").read(80).decode("latin1").strip(),
                            "stl_bbox_lps": np.array(stl.bounds).round(2).tolist(),
                            "mask_bbox_lps": np.array([pts.min(0), pts.max(0)]).round(2).tolist(),
                            "stl_volume_ml": float(stl.volume / 1000), "mask_volume_ml": float(len(idx) * np.prod(spacing_from_affine(A_p)) / 1000)}
    except Exception as e:  # report, don't hide
        rep["stl_check"] = {"error": repr(e)}

    # ---- 6: QC overlays ----
    def norm(x):
        lo, hi = np.percentile(x, [1, 99.5]); return np.clip((x - lo) / (hi - lo + 1e-6), 0, 1)
    rng = np.random.default_rng(0)
    cmap = rng.uniform(0.15, 1, (len(names) + 1, 3)); cmap[0] = 0
    vox_ras = np.abs(prim.affine[:3, :3]).argmax(0)  # which RAS axis each voxel axis mostly follows
    ax_of = {r: int(np.where(vox_ras == r)[0][0]) for r in range(3)}
    kc = canon["vastus_lateralis"]; ctr = np.argwhere(kc).mean(0).astype(int)
    knee = np.argwhere(canon["patella"]).mean(0).astype(int)
    views = [("sagittal", ax_of[0], ctr), ("coronal", ax_of[1], knee), ("axial (mid-thigh)", ax_of[2], ctr)]
    fig, axs = plt.subplots(2, 3, figsize=(15, 10))
    for col, (title, axis, c0) in enumerate(views):
        sl = [slice(None)] * 3; sl[axis] = c0[axis]
        im2, lb2 = norm(img)[tuple(sl)], flat[tuple(sl)]
        rgb = np.dstack([im2] * 3); ov2 = cmap[lb2]; a = (lb2 > 0)[..., None] * 0.45
        for row, data in enumerate([np.dstack([im2] * 3), rgb * (1 - a) + ov2 * a]):
            ax = axs[row, col]; ax.imshow(np.rot90(data), interpolation="nearest"); ax.set_axis_off()
            ax.set_title(f"{title} — {'MRI (T1 Dixon W)' if row == 0 else 'reference labels'}")
    fig.suptitle("UM-5T6TZ7-S01 ingest QC: dcm2niix NIfTI + published reference segmentation (no resampling)")
    fig.tight_layout(); fig.savefig(FIG / "ingest_qc_overlays.png", dpi=110); plt.close(fig)

    rep["runtime_s"] = round(time.time() - t0, 1)
    json.dump(rep, open(MET / "ingest_report.json", "w"), indent=1, default=str)
    json.dump(rep, open(PROC / "ingest_report.json", "w"), indent=1, default=str)
    print(json.dumps({k: rep[k] for k in ["laterality", "stl_check"]}, indent=1, default=str))
    print("reference:", {k: v for k, v in rep["reference"].items() if k not in ("labelmap_colortable",)})


if __name__ == "__main__":
    main()
