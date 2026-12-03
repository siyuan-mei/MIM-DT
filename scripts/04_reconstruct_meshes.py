"""P3 — 3-D surface reconstruction + mesh QA for reference-label and predicted anatomy.

Representations:
  reference : meshes reconstructed by MIM-DT from the published reference labels (our algorithm, their labels)
  predicted : meshes reconstructed from MuscleMap predictions (fully automatic)
  (hybrid demo anatomy is composed downstream: predicted where available, reference otherwise)
The published STL files are used ONLY as an independent comparison target, never as output.
High-resolution scientific meshes -> $MIMDT_WORK/meshes/<repr>/<id>.vtp
"""
import json, os, sys, zipfile, time
from pathlib import Path
from multiprocessing import Pool
import numpy as np
import pandas as pd
import nibabel as nib

from mimdt import ROOT
from mimdt.anatomy import load_mapping, structures, eval_items
from mimdt.geometry import LPS_TO_RAS, spacing_from_affine
from mimdt import meshing as M

DATA = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2"
PROC = DATA / "processed_v1"
WORKM = Path(os.environ["MIMDT_WORK"]) / "meshes"
MET = ROOT / "results" / "metrics"
TMP = Path(os.environ.get("TMPDIR", "/tmp")) / "mimdt_mesh"
STL_PREFIX = "Final Model STL files/Segmentation_"
# STL filenames differ slightly from seg.nrrd segment names
STL_NAME_FIX = {"Tendon_Patella": "Ligament_Patella"}

G = {}


def init(lay, meta, pred, A):
    G.update(lay=lay, meta=meta, pred=pred, A=A)


def ref_mask(seg2id, segs):
    m = np.zeros(G["lay"].shape[:3], bool)
    for s in segs:
        cid = seg2id[s.strip()]
        m |= G["lay"][..., G["meta"]["layer_of"][cid]] == G["meta"]["labels"][cid]
    return m


def stl_path(segname):
    n = segname.strip()
    n = STL_NAME_FIX.get(n, n)
    cands = list(TMP.glob(f"Final Model STL files/Segmentation_{n}*.stl"))
    return cands[0] if cands else None


def job(args):
    repr_, cid, segs, mmlab, seg2id = args
    t0 = time.time()
    vox_ml = float(np.prod(spacing_from_affine(G["A"])) / 1000)
    if repr_ == "reference":
        m = ref_mask(seg2id, segs)
    else:
        m = G["pred"] == mmlab
    row = {"repr": repr_, "structure": cid, "mask_volume_ml": float(m.sum() * vox_ml)}
    if not m.any():
        row["status"] = "empty_mask"; return row
    poly = M.mask_to_polydata(m, G["A"], smooth_iter=20, passband=0.1)
    out = WORKM / repr_ / f"{cid}.vtp"; out.parent.mkdir(parents=True, exist_ok=True)
    M.write_vtp(poly, out)
    q = M.mesh_quality(poly)
    row.update(q); row["status"] = "ok"
    row["mesh_vs_mask_volume_rel"] = (q["volume_ml"] - row["mask_volume_ml"]) / row["mask_volume_ml"]
    # independent comparison with published STL (union of STLs for groups)
    stl_polys = [M.read_stl(p) for p in (stl_path(s) for s in segs) if p is not None]
    if len(stl_polys) == 1:
        stl = stl_polys[0]
        sq = M.mesh_quality(stl)
        row["stl_volume_ml"] = sq["volume_ml"]; row["stl_watertight"] = sq["watertight"]
        d = M.surface_distance(poly, stl, n=20000)
        row.update({f"to_stl_{k}": v for k, v in d.items()})
        if repr_ == "reference":  # smoothing ablation: raw flying edges vs smoothed
            raw = M.mask_to_polydata(m, G["A"], smooth_iter=0)
            dr = M.surface_distance(raw, stl, n=20000)
            rq = M.mesh_quality(raw)
            row.update(raw_volume_ml=rq["volume_ml"], raw_area_mm2=rq["area_mm2"], raw_tri_quality_p01=rq["tri_quality_p01"],
                       raw_to_stl_mean_mm=dr["mean_mm"], raw_to_stl_hd95_mm=dr["hd95_mm"])
    row["runtime_s"] = round(time.time() - t0, 2)
    return row


def main():
    MET.mkdir(parents=True, exist_ok=True); TMP.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(DATA / "raw" / "Final_Model_STL_files.zip") as z:
        z.extractall(TMP)
    refimg = nib.load(str(PROC / "ref" / "ref_structures_layered.nii.gz"))
    lay = np.asanyarray(refimg.dataobj); meta = json.load(open(PROC / "ref" / "ref_structures_layered.json"))
    A = LPS_TO_RAS @ refimg.affine
    predp = PROC / "pred" / "w_dseg.nii.gz"
    from mimdt.io_medical import labels_on_reference_grid
    # predictions are stored on the canonical-RAS grid -> map (losslessly) onto the reference grid
    pred = (labels_on_reference_grid(predp, PROC / "mri" / "t1_dixon_w.nii.gz")[0].astype(np.int32)
            if predp.exists() else np.zeros(lay.shape[:3], np.int32))
    assert pred.shape == lay.shape[:3]
    mapping = load_mapping()
    seg2id = {seg.strip(): s.canonical_id for s in mapping if s.role == "structure" for seg in s.ref_segments}
    jobs = [("reference", s.canonical_id, s.ref_segments, None, seg2id) for s in structures(mapping)]
    pred_items = [s for s in mapping if s.musclemap_label and s.role in ("structure", "eval_group")]
    jobs += [("predicted", s.canonical_id, s.ref_segments, s.musclemap_label, seg2id) for s in pred_items]
    n = int(os.environ.get("SLURM_CPUS_PER_TASK", 8))
    with Pool(n, initializer=init, initargs=(lay, meta, pred, A)) as pool:
        rows = pool.map(job, jobs, chunksize=1)
    df = pd.DataFrame(rows)
    df.to_csv(MET / "mesh_qa.csv", index=False, float_format="%.4f")
    # penetration checks between adjacent structures (reference meshes vs published STL)
    pairs = [("vastus_lateralis", "femur"), ("vastus_lateralis", "vastus_intermedius"), ("vastus_intermedius", "femur"),
             ("rectus_femoris", "vastus_intermedius"), ("vastus_medialis", "vastus_intermedius"),
             ("gastrocnemius_medial", "soleus"), ("patella", "femur"), ("quadriceps_tendon", "patella")]
    byid = {s.canonical_id: s for s in mapping}
    pen = []
    for a, b in pairs:
        r = {"a": a, "b": b}
        for rep in ["reference", "predicted"]:
            pa, pb = WORKM / rep / f"{a}.vtp", WORKM / rep / f"{b}.vtp"
            if pa.exists() and pb.exists():
                r[f"{rep}_frac_a_vertices_inside_b"] = M.inside_fraction(M.read_vtp(pa), M.read_vtp(pb))
        sa, sb = stl_path(byid[a].ref_segments[0]), stl_path(byid[b].ref_segments[0])
        if sa and sb:
            r["published_stl_frac_a_vertices_inside_b"] = M.inside_fraction(M.read_stl(sa), M.read_stl(sb))
        pen.append(r)
    json.dump(pen, open(MET / "mesh_penetration.json", "w"), indent=1)
    ok = df[df.status == "ok"]
    s = {rep: {"n_meshes": int((ok["repr"] == rep).sum()), "watertight_frac": float(ok[ok["repr"] == rep].watertight.mean()),
               "median_to_stl_mean_mm": float(ok[ok["repr"] == rep].to_stl_mean_mm.median()),
               "median_to_stl_hd95_mm": float(ok[ok["repr"] == rep].to_stl_hd95_mm.median()),
               "total_faces": int(ok[ok["repr"] == rep].n_faces.sum())} for rep in ["reference", "predicted"]}
    json.dump({"summary": s, "penetration": pen}, open(MET / "mesh_summary.json", "w"), indent=1)
    print(json.dumps(s, indent=1)); print(json.dumps(pen, indent=1))


if __name__ == "__main__":
    main()
