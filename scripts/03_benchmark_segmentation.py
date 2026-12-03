"""P2 — Per-structure benchmark of MuscleMap predictions vs. the published reference segmentation.

Rules (see docs/01): only structures with compatible semantics are scored (mapping rows
`one_to_one` / `many_to_one`); predictions on other grids are mapped onto the reference grid with
nearest-neighbour interpolation in physical space (labels are never interpolated linearly). Empty
predictions are scored Dice 0 and flagged 'missed'. Left-side labels in a right-limb image are
counted as laterality errors. Nothing is excluded silently: unevaluable rows are listed with reasons.
"""
import json
import sys, os
from pathlib import Path
import numpy as np
import pandas as pd
import nibabel as nib
import SimpleITK as sitk
import matplotlib.pyplot as plt

from mimdt import ROOT
from mimdt.anatomy import load_mapping, eval_items
from mimdt.seg_metrics import compare
from mimdt.geometry import LPS_TO_RAS, spacing_from_affine

DATA = Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2" / "processed_v1"
MET, FIG = ROOT / "results" / "metrics", ROOT / "results" / "figures"
VARIANTS = {"w": "T1 Dixon water (native)", "w_lowres": "T1 Dixon water, degraded 2.3x2.3x3.0 mm", "in_phase": "T1 Dixon in-phase"}


def to_ref_grid(pred_path, ref_img_path):
    ref = sitk.ReadImage(str(ref_img_path))
    pr = sitk.ReadImage(str(pred_path))
    same = (pr.GetSize() == ref.GetSize() and np.allclose(pr.GetOrigin(), ref.GetOrigin(), atol=1e-3)
            and np.allclose(pr.GetSpacing(), ref.GetSpacing(), atol=1e-4) and np.allclose(pr.GetDirection(), ref.GetDirection(), atol=1e-5))
    if not same:
        pr = sitk.Resample(pr, ref, sitk.Transform(), sitk.sitkNearestNeighbor, 0, pr.GetPixelID())
    arr = sitk.GetArrayFromImage(pr).transpose(2, 1, 0)  # back to nibabel (i,j,k) order
    return arr, same


def main():
    MET.mkdir(parents=True, exist_ok=True); FIG.mkdir(parents=True, exist_ok=True)
    refimg = nib.load(str(DATA / "ref" / "ref_structures_layered.nii.gz"))
    lay = np.asanyarray(refimg.dataobj)
    meta = json.load(open(DATA / "ref" / "ref_structures_layered.json"))
    A = LPS_TO_RAS @ refimg.affine
    sp = spacing_from_affine(A)
    mapping = load_mapping()
    byid = {s.canonical_id: s for s in mapping}
    seg2id = {seg.strip(): s.canonical_id for s in mapping if s.role == "structure" for seg in s.ref_segments}

    def ref_mask(item):
        m = np.zeros(lay.shape[:3], bool)
        for seg in item.ref_segments:
            cid = seg2id[seg.strip()]
            v = meta["labels"][cid]; li = meta["layer_of"][cid]
            m |= lay[..., li] == v
        return m

    items = eval_items(mapping)
    refs = {it.canonical_id: ref_mask(it) for it in items}
    rows, extra = [], {}
    mmjson = json.load(open(Path(os.environ["MIMDT_EXTERNAL"]) / "MuscleMap/scripts/models/wholebody/v1.4/contrast_agnostic_wholebody_model.json"))
    mmname = {l["value"]: f'{l["side"]} {l["anatomy"]}' for l in mmjson["labels"]}
    primary = DATA / "mri" / "t1_dixon_w.nii.gz"
    for var, desc in VARIANTS.items():
        p = DATA / "pred" / f"{var}_dseg.nii.gz"
        if not p.exists():
            extra[var] = {"status": "prediction_missing"}; continue
        pred, same = to_ref_grid(p, primary)
        vals, counts = np.unique(pred, return_counts=True)
        vox_ml = np.prod(sp) / 1000
        labs = {int(v): round(float(c * vox_ml), 2) for v, c in zip(vals, counts) if v}
        evaluated = {it.musclemap_label for it in items}
        extra[var] = {"resampled_to_reference_grid": not same,
                      "left_label_volume_ml": {mmname.get(k, k): v for k, v in labs.items() if k % 2 == 1 and k != 6160},
                      "unevaluated_right_label_volume_ml": {mmname.get(k, k): v for k, v in labs.items() if (k % 2 == 0 or k == 6160) and k not in evaluated},
                      "n_labels_predicted": len(labs)}
        for it in items:
            pm = pred == it.musclemap_label
            r = compare(pm, refs[it.canonical_id], sp)
            rows.append({"variant": var, "structure": it.canonical_id, "name": it.name, "tissue": it.tissue,
                         "mm_label": it.musclemap_label, "mapping": it.mm_mapping, **r})
        print(var, "done")
    df = pd.DataFrame(rows)
    df.to_csv(MET / "segmentation_benchmark.csv", index=False, float_format="%.4f")
    # summary
    summ = {}
    for var in df.variant.unique():
        d = df[df.variant == var]
        ok = d[d.status == "ok"]
        summ[var] = {"description": VARIANTS[var], "n_scored": int(len(d)), "n_missed": int((d.status == "missed").sum()),
                     "dice_mean": float(d.dice.mean()), "dice_median": float(d.dice.median()),
                     "dice_mean_muscle": float(d[d.tissue == "muscle"].dice.mean()), "dice_mean_bone": float(d[d.tissue == "bone"].dice.mean()),
                     "hd95_median_mm": float(ok.hd95_mm.median()), "assd_median_mm": float(ok.assd_mm.median()),
                     "abs_rve_median": float(ok.rve.abs().median())}
    not_scored = [{"structure": s.canonical_id, "reason": s.mm_mapping, "notes": s.notes} for s in mapping
                  if not s.evaluable and s.role == "structure"]
    out = {"summary": summ, "label_audit": extra, "not_scored": not_scored,
           "rules": "Dice/IoU/HD95/ASSD on reference grid (LPS, 1.154x1.154x1.2 mm); NN mapping for other grids"}
    json.dump(out, open(MET / "segmentation_summary.json", "w"), indent=1)
    print(json.dumps(summ, indent=1))

    plot_figures(df)


def plot_figures(df):
    """Figures from the per-structure benchmark table (re-runnable with --figures-only, no recomputation)."""
    FIG.mkdir(parents=True, exist_ok=True)
    if "w" in df.variant.values:
        d0 = df[df.variant == "w"].sort_values("dice")
        fig, ax = plt.subplots(figsize=(8, 11))
        y = np.arange(len(d0))
        for k, (var, mk) in enumerate([("w", "o"), ("w_lowres", "s"), ("in_phase", "^")]):
            dv = df[df.variant == var].set_index("structure").reindex(d0.structure)
            if dv.dice.notna().any():
                ax.scatter(dv.dice, y, marker=mk, label=VARIANTS[var], s=28, alpha=0.85)
        ax.set_yticks(y); ax.set_yticklabels(d0.name, fontsize=8); ax.set_xlabel("Dice vs published reference")
        ax.set_xlim(0, 1); ax.set_ylim(-1, len(d0)); ax.grid(axis="x", alpha=0.3)
        # legend above the axes so it never covers a structure row; two-line title fits the figure width
        ax.legend(loc="lower center", bbox_to_anchor=(0.5, 1.0), ncol=1, fontsize=8, frameon=False)
        fig.suptitle("MuscleMap v1.4 (pretrained, no training)\nper-structure Dice, UM-5T6TZ7-S01", fontsize=11)
        fig.tight_layout(); fig.savefig(FIG / "seg_dice_per_structure.png", dpi=130); plt.close(fig)
        # robustness: Dice drop vs reference volume
        if "w_lowres" in df.variant.values:
            a = df[df.variant == "w"].set_index("structure"); b = df[df.variant == "w_lowres"].set_index("structure")
            fig, ax = plt.subplots(figsize=(6.5, 4.5))
            ax.scatter(a.vol_ref_ml, a.dice - b.dice.reindex(a.index), c=["#8a6" if t == "bone" else "#b54" for t in a.tissue])
            for sid in a.index:
                if (a.dice - b.dice)[sid] > 0.08:
                    ax.annotate(a.loc[sid, "name"], (a.loc[sid, "vol_ref_ml"], (a.dice - b.dice)[sid]), fontsize=7)
            ax.set_xscale("log"); ax.set_xlabel("reference volume (mL, log)"); ax.set_ylabel("Dice(native) − Dice(degraded)")
            ax.axhline(0, color="k", lw=0.6); ax.set_title("Resolution robustness: small structures degrade more?")
            fig.tight_layout(); fig.savefig(FIG / "seg_resolution_robustness.png", dpi=130); plt.close(fig)



if __name__ == "__main__":
    if "--figures-only" in sys.argv:
        plot_figures(pd.read_csv(MET / "segmentation_benchmark.csv"))
    else:
        main()
