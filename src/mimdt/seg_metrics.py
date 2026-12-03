"""Per-structure segmentation metrics in physical units (mm).

Conventions (documented in docs/01_anatomical_reconstruction.md):
- Both masks empty -> structure skipped (not counted).
- Prediction empty, reference non-empty -> Dice=IoU=0, distances = NaN, flagged 'missed'.
- HD95 = max of directed 95th percentiles; ASSD = mean of all symmetric surface distances;
  computed on surface voxels with anisotropic spacing via EDT.
"""
import numpy as np
from scipy import ndimage as ndi


def _surface(m):
    return m & ~ndi.binary_erosion(m, structure=ndi.generate_binary_structure(3, 1), border_value=0)


def surface_distances(a, b, spacing):
    sa, sb = _surface(a), _surface(b)
    dt_b = ndi.distance_transform_edt(~sb, sampling=spacing)
    dt_a = ndi.distance_transform_edt(~sa, sampling=spacing)
    return dt_b[sa], dt_a[sb]


def components(m):
    lab, n = ndi.label(m, structure=ndi.generate_binary_structure(3, 3))
    if n == 0:
        return 0, 0.0
    sizes = np.bincount(lab.ravel())[1:]
    return int(n), float(sizes.max() / sizes.sum())


def crop_pair(a, b, margin=3):
    m = a | b
    idx = np.argwhere(m)
    lo = np.maximum(idx.min(0) - margin, 0)
    hi = np.minimum(idx.max(0) + margin + 1, m.shape)
    sl = tuple(slice(l, h) for l, h in zip(lo, hi))
    return a[sl], b[sl]


def compare(pred, ref, spacing):
    pred, ref = pred.astype(bool), ref.astype(bool)
    vox = float(np.prod(spacing))
    vp, vr = int(pred.sum()), int(ref.sum())
    out = {"vol_pred_ml": vp * vox / 1000, "vol_ref_ml": vr * vox / 1000}
    if vp == 0 and vr == 0:
        out["status"] = "both_empty"
        return out
    inter = int((pred & ref).sum())
    out.update(dice=2 * inter / (vp + vr), iou=inter / (vp + vr - inter),
               rve=(vp - vr) / vr if vr else np.nan,
               fp_ml=(vp - inter) * vox / 1000, fn_ml=(vr - inter) * vox / 1000)
    out["n_components_pred"], out["largest_cc_frac_pred"] = components(pred)
    out["n_components_ref"], _ = components(ref)
    if vp == 0:
        out.update(status="missed", hd95_mm=np.nan, assd_mm=np.nan)
        return out
    if vr == 0:
        out.update(status="no_reference", hd95_mm=np.nan, assd_mm=np.nan)
        return out
    a, b = crop_pair(pred, ref)
    d_ab, d_ba = surface_distances(a, b, spacing)
    alld = np.concatenate([d_ab, d_ba])
    # HD95: max of the two directed 95th percentiles (MONAI convention)
    hd95 = max(np.percentile(d_ab, 95), np.percentile(d_ba, 95))
    out.update(status="ok", hd95_mm=float(hd95),
               assd_mm=float(alld.mean()), hd_max_mm=float(alld.max()))
    return out
