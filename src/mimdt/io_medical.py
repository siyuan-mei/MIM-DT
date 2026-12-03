"""Readers for the UM dataset: NRRD volumes, Slicer multi-layer .seg.nrrd, NIfTI."""
import re
import numpy as np
import nrrd
import nibabel as nib
from .geometry import nrrd_affine_lps, LPS_TO_RAS


def read_nrrd_volume(path):
    data, hdr = nrrd.read(str(path))
    return data, nrrd_affine_lps(hdr), hdr


def read_slicer_seg(path):
    """Decode a Slicer .seg.nrrd (possibly 4D with overlapping layers).

    Returns (masks: dict name->bool array (I,J,K), affine_lps, header). Segment names are
    returned exactly as stored (including trailing spaces) and also stripped via .strip().
    """
    data, hdr = nrrd.read(str(path))
    A = nrrd_affine_lps(hdr)
    if data.ndim == 3:
        data = data[None]
    segs = {}
    keys = [k for k in hdr if re.match(r"Segment\d+_Name$", k)]
    for k in keys:
        i = k.split("_")[0]
        name = hdr[k]
        layer = int(hdr.get(f"{i}_Layer", 0))
        val = int(hdr[f"{i}_LabelValue"])
        segs[name.strip()] = data[layer] == val
    # optional extent offset (Slicer may store cropped volumes; here full volume expected)
    return segs, A, hdr


def save_nifti_from_lps(arr, affine_lps, path, dtype=None):
    """Write an array defined on an LPS voxel grid to NIfTI (RAS affine), no resampling."""
    A_ras = LPS_TO_RAS @ affine_lps
    img = nib.Nifti1Image(arr.astype(dtype) if dtype else arr, A_ras)
    img.set_qform(A_ras, code=1); img.set_sform(A_ras, code=1)
    nib.save(img, str(path))


def load_nifti_lps(path):
    img = nib.load(str(path))
    return np.asanyarray(img.dataobj), LPS_TO_RAS @ img.affine, img


def labels_on_reference_grid(label_path, ref_path):
    """Load a label image on the voxel grid of `ref_path` (nearest neighbour in physical space).

    Exact (lossless) when both grids are related by an axis permutation/flip, as for canonical-RAS
    copies of the same acquisition. Returns (array in nibabel (i,j,k) order of the reference, same_grid).
    """
    import SimpleITK as sitk
    ref = sitk.ReadImage(str(ref_path))
    lab = sitk.ReadImage(str(label_path))
    same = (lab.GetSize() == ref.GetSize() and np.allclose(lab.GetOrigin(), ref.GetOrigin(), atol=1e-3)
            and np.allclose(lab.GetSpacing(), ref.GetSpacing(), atol=1e-4)
            and np.allclose(lab.GetDirection(), ref.GetDirection(), atol=1e-5))
    if not same:
        lab = sitk.Resample(lab, ref, sitk.Transform(), sitk.sitkNearestNeighbor, 0, lab.GetPixelID())
    return sitk.GetArrayFromImage(lab).transpose(2, 1, 0), same
