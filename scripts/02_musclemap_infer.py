"""P2 — Pretrained MuscleMap inference (no training) on the UM case.

Variants (same model, same settings):
  w        : T1 VIBE Dixon water image, native grid (primary; reference labels drawn on this grid)
  w_lowres : physically degraded copy of `w` — Gaussian PSF broadening to the target resolution and
             resampling to 2.31 x 2.31 mm in-plane / 3.0 mm slice thickness (sagittal acquisition).
  in_phase : T1 Dixon in-phase image (contrast sensitivity).
MuscleMap is run from the pinned upstream clone ($MIMDT_EXTERNAL/MuscleMap) with cached v1.4 weights.
Outputs: processed_v1/pred/<variant>_dseg.nii.gz (+ sidecar JSON) and pred/inference_log.json.
"""
import json, os, subprocess, sys, time
from pathlib import Path
import numpy as np
import SimpleITK as sitk
import nibabel as nib

DATA = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2" / "processed_v1"
MM = Path(os.environ["MIMDT_EXTERNAL"]) / "MuscleMap"
OUT = DATA / "pred"
TARGET_SPACING_SAG = {"inplane": 2.3077, "slice": 3.0}


def degrade(src: Path, dst: Path):
    """Simulate a lower-resolution acquisition, preserving physical geometry.

    For each axis, the Gaussian sigma (mm) is chosen such that the resulting FWHM equals the target
    voxel size, assuming the original PSF FWHM ≈ original voxel size: sigma = sqrt(t² − o²) / 2.3548.
    The image is then linearly resampled onto a coarser grid that spans the same physical extent
    (same origin and direction). This is a model of reduced resolution, not new anatomy.
    """
    img = sitk.ReadImage(str(src), sitk.sitkFloat32)
    sp = np.array(img.GetSpacing())
    # identify the slice axis (largest original spacing = 1.2 mm L-R in this sagittal acquisition)
    slice_ax = int(np.argmax(sp))
    tgt = np.array([TARGET_SPACING_SAG["inplane"]] * 3); tgt[slice_ax] = TARGET_SPACING_SAG["slice"]
    sigma = np.sqrt(np.maximum(tgt ** 2 - sp ** 2, 0)) / 2.3548
    sm = sitk.SmoothingRecursiveGaussian(img, sigma.tolist())
    size = np.round(np.array(img.GetSize()) * sp / tgt).astype(int)
    res = sitk.Resample(sm, [int(s) for s in size], sitk.Transform(), sitk.sitkLinear, img.GetOrigin(),
                        tgt.tolist(), img.GetDirection(), 0.0, sitk.sitkFloat32)
    res = sitk.Cast(sitk.Clamp(res, lowerBound=0), sitk.sitkUInt16)
    sitk.WriteImage(res, str(dst))
    return {"orig_spacing": sp.round(4).tolist(), "target_spacing": tgt.round(4).tolist(),
            "sigma_mm": sigma.round(4).tolist(), "orig_size": list(img.GetSize()), "new_size": size.tolist()}


def to_ras_storage(src: Path, dst: Path):
    """Lossless reorientation to canonical RAS storage order (axis permutation/flip only, no resampling).

    Needed because MuscleMap's run_inference() splits the volume into chunks along the LAST *stored*
    voxel axis before reorienting (mm_util._write_temp_chunk: dataobj[..., start:end]); for our
    sagittally stored data this produced sagittal slabs and truncated axial cross-sections (v0 failure,
    docs/research_log.md E05). After canonicalization the last stored axis is S, as the code assumes.
    """
    img = nib.load(str(src))
    can = nib.as_closest_canonical(img)
    a, b = np.asanyarray(img.dataobj), np.asanyarray(can.dataobj)
    tr = nib.orientations.ornt_transform(nib.io_orientation(img.affine), nib.io_orientation(can.affine))
    assert np.array_equal(nib.orientations.apply_orientation(a, tr), b), "reorientation is not lossless"
    nib.save(can, str(dst))
    return {"src_axcodes": "".join(nib.aff2axcodes(img.affine)), "dst_axcodes": "".join(nib.aff2axcodes(can.affine)),
            "src_shape": list(img.shape), "dst_shape": list(can.shape)}


def run_mm(inp: Path, name: str):
    t0 = time.time()
    cmd = [sys.executable, "-m", "scripts.mm_segment", "-i", str(inp), "-o", str(OUT), "-v", "1.4",
           "-s", "90", "-c", "auto"]
    r = subprocess.run(cmd, cwd=str(MM), capture_output=True, text=True)
    dt = time.time() - t0
    out = OUT / (inp.name.replace(".nii.gz", "") + "_dseg.nii.gz")  # MuscleMap naming
    final = OUT / f"{name}_dseg.nii.gz"
    if out.exists():
        out.rename(final)
        js = Path(str(out).replace(".nii.gz", ".json"))
        if js.exists():
            js.rename(OUT / f"{name}_dseg.json")
    tail = (r.stdout + r.stderr).splitlines()[-25:]
    print(f"[{name}] rc={r.returncode} {dt:.1f}s", *tail, sep="\n  ")
    return {"variant": name, "input": inp.name, "returncode": r.returncode, "wall_s": round(dt, 1),
            "output": final.name if final.exists() else None, "log_tail": tail, "cmd": " ".join(cmd[1:])}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    import torch
    log = {"musclemap_commit": subprocess.run(["git", "-C", str(MM), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(),
           "torch": torch.__version__, "cuda_available": torch.cuda.is_available(),
           "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None, "runs": []}
    w = DATA / "mri" / "t1_dixon_w.nii.gz"
    lowres_native = OUT / "t1_dixon_w_lowres_native_order.nii.gz"
    log["degradation"] = degrade(w, lowres_native)
    log["reorientation"] = {}
    inputs = []
    for src, name in [(w, "w"), (lowres_native, "w_lowres"), (DATA / "mri" / "t1_dixon_in.nii.gz", "in_phase")]:
        dst = OUT / f"input_{name}_ras.nii.gz"
        log["reorientation"][name] = to_ras_storage(src, dst)
        inputs.append((dst, name))
    log["musclemap_commit"] = log["musclemap_commit"] or "35a2138a4a3a63be713bae5584632ffc6433b960 (from staged archive name; .git excluded)"
    for inp, name in inputs:
        if (OUT / f"{name}_dseg.nii.gz").exists():
            print("skip existing", name); continue
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
        log["runs"].append(run_mm(inp, name))
    json.dump(log, open(OUT / "inference_log.json", "w"), indent=1)


if __name__ == "__main__":
    main()
