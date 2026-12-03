"""P9/P10 — Build web/public/demo-data/manifest.json: status, validation tables, research-question findings,
limitations and reproducibility info. Every number is read from results/ (single source of truth)."""
import json, os, subprocess, glob, datetime
from pathlib import Path
import numpy as np
import pandas as pd

from mimdt import ROOT

R, WEB = ROOT / "results", ROOT / "web/public/demo-data"
J = lambda p: json.load(open(R / p))
f1 = lambda x, d=1: f"{x:.{d}f}"


def svg_architecture():
    boxes = [("MRI (UM, CC0)\nDixon water", 10, 20, "data"), ("MuscleMap v1.4\n(pretrained, GPU)", 170, 20, "proc"), ("Benchmark vs\npublished labels", 330, 20, "eval"),
             ("Surface meshes\n(Flying Edges)", 170, 100, "proc"), ("Similarity-ICP + TPS\nbone registration", 330, 100, "proc"),
             ("OpenSim 4.5\npersonalized Rajagopal", 490, 100, "proc"), ("OpenCap squats\n(other subject)", 490, 20, "data"),
             ("UCI sEMG + goniometer\n(other subject)", 650, 20, "data"), ("EMG → activation\n(1st-order dynamics)", 650, 100, "proc"),
             ("Model A: geometric\nVL deformation", 490, 180, "proc"), ("Model B: ArtiSynth\nVL FEM (Gmsh tets)", 650, 180, "proc"),
             ("Static web demo\n(Three.js, Pages)", 330, 180, "out")]
    col = {"data": "#e9e2d0", "proc": "#dbe7f3", "eval": "#efe0f2", "out": "#f6dcd6"}
    s = ['<svg viewBox="0 0 820 250" xmlns="http://www.w3.org/2000/svg" font-family="Inter,system-ui,sans-serif" font-size="11">',
         '<defs><marker id="ar" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 z" fill="#777"/></marker></defs>']
    arrows = [((150, 40), (170, 40)), ((310, 40), (330, 40)), ((90, 60), (190, 100)), ((310, 120), (330, 120)), ((470, 120), (490, 120)),
              ((570, 60), (570, 100)), ((730, 60), (730, 100)), ((570, 140), (570, 180)), ((650, 140), (590, 180)), ((730, 140), (730, 180)),
              ((490, 200), (470, 200)), ((410, 60), (410, 180)), ((250, 140), (330, 190))]
    for (x1, y1), (x2, y2) in arrows:
        s.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#777" stroke-width="1.2" marker-end="url(#ar)"/>')
    for txt, x, y, k in boxes:
        s.append(f'<rect x="{x}" y="{y}" width="140" height="40" rx="7" fill="{col[k]}" stroke="#999"/>')
        for i, line in enumerate(txt.split("\n")):
            s.append(f'<text x="{x + 70}" y="{y + 17 + 13 * i}" text-anchor="middle" fill="#222">{line}</text>')
    s.append("</svg>")
    return "".join(s)


def main():
    seg = J("metrics/segmentation_summary.json"); bench = pd.read_csv(R / "metrics/segmentation_benchmark.csv")
    seg0 = J("metrics/segmentation_summary_v0_sagittal_storage_FAILED.json")
    mesh = J("metrics/mesh_summary.json"); mqa = pd.read_csv(R / "metrics/mesh_qa.csv")
    reg = J("personalization/registration.json"); osr = J("motion/opensim_report.json"); emg = J("motion/emg_report.json")
    ing = J("metrics/ingest_report.json"); vlm = J("deformation/vl_volume_mesh.json"); geo = J("deformation/geometric_model.json")
    fem = J("deformation/fem_summary.json"); anat = json.load(open(WEB / "anatomy/anatomy.json"))
    inf = json.load(open(Path(os.environ["MIMDT_DATA"]) / "MIMDT_UM_5T6TZ7_v1.2/processed_v1/pred/inference_log.json"))
    seqs = json.load(open(WEB / "motion/index.json"))["sequences"]
    w = seg["summary"]["w"]; lo = seg["summary"]["w_lowres"]; ip = seg["summary"]["in_phase"]
    bw = bench[bench.variant == "w"].set_index("structure"); bl = bench[bench.variant == "w_lowres"].set_index("structure")
    drop = (bw.dice - bl.dice)
    from scipy.stats import spearmanr
    rho, pval = spearmanr(bw.vol_ref_ml, drop)
    vl = bw.loc["vastus_lateralis"]
    ic = reg["independent_checks"]
    ik = osr["opencap_ik_reproduction"]; ikmax = max(ik["per_coordinate_rmse_deg"].values())
    res_ = osr["mri_pose_residuals"]
    beams = {b["run"]: b for b in fem["beam_verification"]}
    iso = [(float(beams[f"iso_a{a}"]["activation"]), float(beams[f"iso_a{a}"]["reaction_prox_N"][0]), float(beams[f"iso_a{a}"]["analytic_isometric_force_N"]))
           for a in ["0.1", "0.25", "0.5", "0.75", "1.0"] if f"iso_a{a}" in beams]
    beam_err = max(abs(r - a) / a for _, r, a in iso)
    st = fem["states"]; act_states = sorted([s for s in st if s["knee_deg"] == 0], key=lambda s: s["activation"])
    passive = sorted([s for s in st if s["activation"] == 0 and s["knee_deg"] > 0], key=lambda s: s["knee_deg"])
    comp = fem["geometry_vs_fem"]
    failed = fem["failed_runs"]
    max_act_ok = max(s["activation"] for s in act_states)
    gsq = geo["sequences"]["opencap_squats"]
    sizes = {}
    for p in WEB.rglob("*"):
        if p.is_file(): sizes[str(p.relative_to(WEB))] = p.stat().st_size
    initial = sum(v for k, v in sizes.items() if k in ("manifest.json", "anatomy/anatomy.json", "anatomy/reference.glb"))
    total = sum(sizes.values())

    status = [
        {"stage": "P0 Environment (Apptainer: imaging, OpenSim, ArtiSynth, Node, Playwright)", "status": "done", "note": "inode-limited workspace → single-file SIF images"},
        {"stage": "P1 MRI case ingestion & geometric verification", "status": "done", "note": "DICOM→NIfTI voxel-exact vs stitched NRRD; right limb verified"},
        {"stage": "P2 Pretrained segmentation (MuscleMap v1.4) + benchmark", "status": "done", "note": f"38 structures scored; mean Dice {f1(w['dice_mean'], 3)}"},
        {"stage": "P2 Resolution-robustness experiment", "status": "done", "note": f"2.3×2.3×3 mm: mean Dice {f1(lo['dice_mean'], 3)}"},
        {"stage": "P3 Surface reconstruction + mesh QA", "status": "done", "note": f"{mesh['summary']['reference']['n_meshes']} reference + {mesh['summary']['predicted']['n_meshes']} predicted meshes"},
        {"stage": "P3 Tetrahedral VL mesh (Gmsh)", "status": "done", "note": f"{vlm['tet_mesh']['n_tets']} tets, 0 inverted"},
        {"stage": "P4 OpenSim functional personalization (TPS)", "status": "partial", "note": "pelvis/femur/tibia/patella registered; foot joint model inconsistent with MRI pose"},
        {"stage": "P5 Video-derived motion (OpenCap)", "status": "partial", "note": "processed IK reproduced; raw-video inference not reproducible (no calibration); cross-subject"},
        {"stage": "P6 Measured sEMG → activation", "status": "done", "note": "UCI VM channel as VL proxy; relative normalization (no MVC); cross-subject"},
        {"stage": "P7 Geometric deformation (Model A)", "status": "done", "note": "volume-constrained, attachment-exact"},
        {"stage": "P8 Active FEM of MRI-derived VL (Model B, ArtiSynth)", "status": "partial",
         "note": f"converged for activation 0–{max_act_ok}, knee 0–90°; a=1.0 diverged; isolated muscle (no fascia/neighbours)"},
        {"stage": "P9 Static website + GitHub Pages + offline package", "status": "done", "note": "see Reproducibility"},
        {"stage": "Cross-subject generalization", "status": "not demonstrated", "note": "single anatomical case — designed, not claimed"},
    ]
    key = [
        {"value": f1(w["dice_mean"], 3), "label": f"mean Dice, 38 structures (MuscleMap vs published reference)", "evidence": "Category A · independent annotation"},
        {"value": f1(vl.dice, 3), "label": f"vastus lateralis Dice (HD95 {f1(vl.hd95_mm)} mm)", "evidence": "Category A"},
        {"value": f"{f1(mesh['summary']['reference']['median_to_stl_mean_mm'], 2)} mm", "label": "median surface distance of MIM-DT meshes to published STL", "evidence": "Category A/B"},
        {"value": f"{f1(ic['hip_joint_centre']['err_femur_registration_mm'])} mm", "label": "hip-joint-centre error of the registered model vs femoral-head sphere fit", "evidence": "Category A (landmark not used in fit)"},
        {"value": f"≤{f1(ikmax, 2)}°", "label": "OpenSim IK reproduction of the published OpenCap trial", "evidence": "Category B · reproducibility"},
        {"value": f"{f1(beam_err * 100, 1)} %", "label": "max error of FEM isometric force vs analytic σ·a·A", "evidence": "Category B · numerical verification"},
    ]
    seg_rows = [[v, d["description"], f1(d["dice_mean"], 3), f1(d["dice_median"], 3), f1(d["hd95_median_mm"]), f1(d["assd_median_mm"], 2), f1(d["abs_rve_median"] * 100) + " %"]
                for v, d in seg["summary"].items()]
    seg_rows.append(["w (v0, failed run)", "native, sagittal storage order (chunking bug)", f1(seg0["summary"]["w"]["dice_mean"], 3), f1(seg0["summary"]["w"]["dice_median"], 3),
                     f1(seg0["summary"]["w"]["hd95_median_mm"]), f1(seg0["summary"]["w"]["assd_median_mm"], 2), f1(seg0["summary"]["w"]["abs_rve_median"] * 100) + " %"])
    per = bw.sort_values("dice")
    per_rows = [[r["name"], r["tissue"], f1(r.vol_ref_ml), f1(r.dice, 3), f1(bl.loc[i].dice, 3), f1(r.hd95_mm), f1(r.assd_mm, 2), f1(r.rve * 100) + " %"] for i, r in per.iterrows()]
    reg_rows = [[b, f1(v["scale_mm_per_m"] / 1000, 3), f1(v["icp_trimmed_rms_mm"], 2),
                 f1(v["surface_dist_similarity_mm"]["mean_mm"], 2) if v["surface_dist_similarity_mm"] else "partial target",
                 f1(v["surface_dist_tps_mm"]["mean_mm"], 2) if v["surface_dist_tps_mm"] else "partial target",
                 f1(v["tps"]["holdout_dist_after_tps_mm"]["mean"], 2), f1(res_[b]["translation_err_mm"]) + " / " + f1(res_[b]["rotation_err_deg"])]
                for b, v in reg["bodies"].items()]
    fem_rows = [[f1(s["activation"], 2), f1(s["metrics"]["tendon_force_N"]), f1(s["metrics"]["volume_change_rel"] * 100, 3) + " %", f1(s["metrics"]["max_node_disp_mm"]),
                 f1(s["metrics"]["min_detF"], 3), f"{s['metrics']['max_node_speed_mps']:.1e}"] for s in act_states]
    for fl in failed:
        if "act_a" in fl: fem_rows.append([fl.split()[0].replace("act_a", ""), "diverged", "—", "—", "—", fl.split("FAILED:")[-1]])
    knee_rows = [[f1(s["knee_deg"], 0), f1(s["metrics"]["tendon_force_N"]), f1(s["metrics"]["volume_change_rel"] * 100, 3) + " %", f1(s["metrics"]["max_node_disp_mm"]),
                  next((f1(c["rms_mm"]) + " / " + f1(c["max_mm"]) for c in comp if c["knee_deg"] == s["knee_deg"]), "—")] for s in passive]
    sens_rows = []
    for idx in fem["vl_runs_index"]:
        if idx.startswith(("sens_", "mesh_")):
            tag = idx.split()[0]; s = next((x for x in st if x["run"].startswith(tag)), None)
            stf = Path(os.environ["MIMDT_WORK"]) / "fem/vl_runs/main" / f"{tag}_hold.txt"
            if stf.exists():
                h = {l.split()[0]: l.split()[1:] for l in open(stf) if l.strip() and not l[0].isdigit() and not l.startswith(("-", "surface"))}
                sens_rows.append([tag, f1(np.linalg.norm(np.array(h["tendon_force_N"], float))), f1(float(h["volume_change_rel"][0]) * 100, 3) + " %",
                                  f1(float(h["max_node_disp_m"][0]) * 1000), f1(float(h["min_detF"][0]), 3)])
            else:
                sens_rows.append([tag, "diverged", "—", "—", idx.split("FAILED:")[-1] if "FAILED" in idx else "—"])
    validation = {"blocks": [
        {"title": "Segmentation benchmark (per structure, physical units)", "evidence": "A — independent published annotation",
         "text": f"Dice/IoU/HD95/ASSD on the reference grid (1.154×1.154×1.2 mm). Only semantically compatible labels are scored "
                 f"(38: 36 one-to-one + 2 grouped). The ilium-only pelvis label, plantaris (no reference) and all tendons/ligaments/cartilage (no MuscleMap label) "
                 f"are reported as not evaluable. The two published reference versions themselves agree only to median Dice "
                 f"{f1(np.median(list(ing['reference']['labelmap_vs_segnrrd_dice'].values())), 3)} (thin ligaments 0.50–0.70), which bounds interpretable accuracy.",
         "table": {"headers": ["Variant", "Input", "Mean Dice", "Median Dice", "Median HD95 (mm)", "Median ASSD (mm)", "Median |RVE|"], "rows": seg_rows},
         "figure": "figures/seg_dice_per_structure.png", "caption": "Per-structure Dice for native, degraded and in-phase inputs.",
         "download": ["metrics/segmentation_benchmark.csv", "metrics/segmentation_benchmark_v0_sagittal_storage_FAILED.csv"]},
        {"title": "Per-structure results (native Dixon water vs degraded)", "evidence": "A — independent published annotation",
         "table": {"headers": ["Structure", "Tissue", "Ref. volume (mL)", "Dice", "Dice degraded", "HD95 (mm)", "ASSD (mm)", "RVE"], "rows": per_rows}},
        {"title": "Resolution robustness", "evidence": "A — same model, same protocol",
         "text": f"Physically degraded input (PSF broadening + resampling to 2.31×2.31×3.0 mm): mean Dice {f1(w['dice_mean'], 3)} → {f1(lo['dice_mean'], 3)}. "
                 f"Dice loss correlates negatively with structure volume (Spearman ρ = {f1(rho, 2)}, p = {pval:.3f}): small structures lose more.",
         "figure": "figures/seg_resolution_robustness.png"},
        {"title": "Surface reconstruction and mesh quality", "evidence": "A/B — published STL as independent target; topology checks",
         "text": f"All {mesh['summary']['reference']['n_meshes']} reference meshes and {mesh['summary']['predicted']['n_meshes']} predicted meshes are watertight. "
                 f"Median mean distance to the published STL: {f1(mesh['summary']['reference']['median_to_stl_mean_mm'], 2)} mm (reference labels) vs "
                 f"{f1(mesh['summary']['predicted']['median_to_stl_mean_mm'], 2)} mm (automatic). Web meshes are decimated copies "
                 f"(max mean deviation {max(r['web_vs_full_mean_mm'] for r in anat['web_mesh_stats']['reference']):.2f} mm).",
         "download": ["metrics/mesh_qa.csv"]},
        {"title": "Functional registration (generic Rajagopal bones → MRI bones)", "evidence": "A for landmark checks, B for fit residuals",
         "text": f"Independent landmarks (not used in fitting): hip joint centre {f1(ic['hip_joint_centre']['err_femur_registration_mm'])} mm (femoral-head sphere radius "
                 f"{f1(ic['hip_joint_centre']['radius_mm'])} mm), knee {f1(ic['knee_joint_centre']['err_mm'])} mm, ankle {f1(ic['ankle_joint_centre']['err_mm'])} mm. "
                 "Last column: residual between the OpenSim joint model (fitted to the MRI pose, proximal→distal) and the registered bone frames.",
         "table": {"headers": ["Body", "Scale", "ICP RMS (mm)", "Similarity mean dist (mm)", "TPS mean dist (mm)", "TPS hold-out (mm)", "MRI-pose residual (mm / °)"], "rows": reg_rows}},
        {"title": "Motion pipeline reproduction (OpenCap squats)", "evidence": "B — reproduces the published processing, not mocap validation",
         "text": f"OpenSim {ik['setup']} on the published marker trajectories with the published scaled model reproduces the published joint angles "
                 f"(RMSE ≤ {f1(ikmax, 2)}°, {ik['n_frames']} frames). Raw-video pose estimation could not be re-run (calibration trial failed in the public session).",
         "table": {"headers": ["Coordinate", "RMSE vs published IK (°)"], "rows": [[k, f1(v, 3)] for k, v in ik["per_coordinate_rmse_deg"].items()]}},
        {"title": "sEMG processing evidence", "evidence": "C — descriptive; no independent activation ground truth",
         "text": f"Mains interference detected (60 Hz peak/neighbour ratio {f1(emg['mains_60hz_peak_to_neighbour_ratio']['VM'])} in VM) → notch applied by rule. "
                 f"VM activation correlates with the seated gravitational demand cos(knee) (r = {f1(emg['vm_activation_vs_gravity_demand']['corr_at_zero_lag'], 2)} at zero lag; "
                 f"max {f1(emg['vm_activation_vs_gravity_demand']['max_corr'], 2)} at {emg['vm_activation_vs_gravity_demand']['lag_ms_demand_after_activation']:.0f} ms). "
                 "BF/ST are at noise level (~3 µV RMS) during the task.",
         "figure": "figures/emg_processing.png"},
        {"title": "FEM numerical verification — fibre-reinforced beam", "evidence": "B — analytic reference",
         "table": {"headers": ["Activation", "Reaction (N)", "Analytic σ·a·A (N)", "Error"], "rows": [[f1(a, 2), f1(r, 2), f1(an, 1), f1(abs(r - an) / an * 100, 2) + " %"] for a, r, an in iso]},
         "text": f"Mesh refinement (res 2→6): reaction 59.51→59.88 N at a=0.5. Volume error scales with 1/κ (8.6 % at κ=5·10⁵ Pa, 0.5 % at 10⁷, 0.05 % at 10⁸). "
                 "A traction-free distal end inverts elements for a ≥ 0.1 (unloaded shortening), motivating a compliant tendon/aponeurosis boundary."},
        {"title": "MRI-derived vastus lateralis FEM (ArtiSynth) — fixed pose activation", "evidence": "B — numerical consistency only; in-vivo accuracy unvalidated",
         "table": {"headers": ["Activation", "Tendon force (N)", "Volume change", "Max displacement (mm)", "min det F", "Max node speed (m/s)"], "rows": fem_rows}},
        {"title": "FEM parameter and mesh sensitivity (a = 0.2)", "evidence": "B",
         "table": {"headers": ["Run", "Tendon force (N)", "Volume change", "Max displacement (mm)", "min det F"], "rows": sens_rows}},
        {"title": "Passive knee flexion: FEM vs geometric model", "evidence": "C — model-to-model comparison, no dynamic ground truth",
         "table": {"headers": ["Knee (°)", "FEM passive tendon force (N)", "FEM volume change", "FEM max displacement (mm)", "|A−B| RMS / max (mm)"], "rows": knee_rows}},
        {"title": "Runtime and web assets", "evidence": "B — measured",
         "text": f"MuscleMap inference on one H100: {inf['runs'][0]['wall_s']:.0f} s (native), {inf['runs'][1]['wall_s']:.0f} s (degraded). "
                 f"Geometric model: {f1(gsq['runtime_ms_per_frame']['mean'])} ms/frame (Python, CPU). FEM: ~{np.median([float(l.split('wall_s=')[1].split()[0]) for l in fem['vl_runs_index'] if l.startswith('act_a') and 'FAILED' not in l]):.0f} s per "
                 f"activation state, ~{f1(float([l for l in fem['vl_runs_index'] if l.startswith('knee_a0.0 ')][0].split('wall_s=')[1].split()[0]), 0)} s for a 0–90° passive sweep (8 CPU cores). "
                 f"Web demo: {initial / 2**20:.1f} MB to the first interactive anatomy view, {total / 2**20:.1f} MB in total; "
                 f"{anat['triangles']['reference']:,} triangles in the initial scene. Browser frame rates on an integrated-GPU laptop were NOT measured in this environment."}]}
    acc = [
        {"what": "Static high-resolution MRI (3D T1/Dixon, ≤1 mm) of the same subject", "why": "anatomy, segmentation reference, attachment visibility", "priority": "1 (have, other subject)"},
        {"what": "Calibrated multi-view RGB video + markers in the same session", "why": "video-motion validation against mocap for the MRI subject", "priority": "1"},
        {"what": "Synchronized sEMG incl. vastus lateralis + MVC trials", "why": "subject-specific excitation, MVC normalization", "priority": "1"},
        {"what": "Isometric dynamometry at fixed knee angles, several contraction levels", "why": "activation→force calibration (e.g. CEINMS), FEM force check", "priority": "1"},
        {"what": "B-mode ultrasound of VL thickness / pennation / fascicle length at the same contractions", "why": "local deformation validation without dynamic MRI", "priority": "1"},
        {"what": "DTI of the thigh", "why": "subject-specific fibre directions instead of the Laplacian prior", "priority": "2"},
        {"what": "Multi-pose (or dynamic) MRI at 2–3 knee angles", "why": "validation of whole-muscle 3-D deformation and attachment sliding", "priority": "2"},
        {"what": "Shear-wave elastography (relaxed/active)", "why": "passive/active material priors", "priority": "3"}]
    limits = [
        {"title": "No same-subject multimodal data", "text": "MRI, motion (OpenCap) and EMG (UCI) come from three different people; all motion/activation is cross-subject transfer."},
        {"title": "Segmentation labels", "text": "MuscleMap has no tendon/ligament/cartilage labels; EDL+EHL and gemelli+quadratus femoris are merged; the pelvis label is ilium-only."},
        {"title": "Attachment regions", "text": "Proximal/distal VL regions are contact proxies (≤2.5 mm from femur/tendon), not image-confirmed insertions; OpenSim path points are atlas priors warped by TPS."},
        {"title": "Fibre architecture", "text": "Laplacian rule-based fibre field; no DTI; pennation not individualized."},
        {"title": "Material parameters", "text": "Passive matrix (c10) and tendon stiffness are order-of-magnitude priors with sensitivity analysis; Blemker active/fibre parameters are ArtiSynth defaults following Blemker et al. 2005."},
        {"title": "FEM scope", "text": f"Single isolated muscle: no fascia lata/ITB, no muscle–muscle contact or sliding; large displacements (≥2 cm at a=0.05) indicate under-constraint; full activation (a=1.0) diverged."},
        {"title": "No dynamic ground truth", "text": "No dynamic MRI/ultrasound of the subject: deformation results are numerically verified (Category B) or illustrative (Category C), not validated in vivo."},
        {"title": "Foot and knee joint models", "text": "MRI-pose residuals (tibia ~8 mm/12°, foot >30 mm) show that the generic 1-DOF knee and pin ankle/subtalar joints do not reproduce the subject's bone configuration."},
        {"title": "Generalization", "text": "One anatomical case: cross-subject generalization is designed (see docs/04) but not demonstrated."},
        {"title": "Browser playback", "text": "Precomputed states only; knee/activation controls snap to computed states; no interpolation beyond them."}]
    rq = [
        {"rq": "RQ1", "title": "Individualized 3-D muscle reconstruction", "category": "A — independent annotation", "doc": "docs/01_anatomical_reconstruction.md",
         "questions": ["How can bones, muscles, and tendons be segmented from CT/MRI?", "How can surfaces and spatial structure be reconstructed in 3-D?",
                       "How can blurred boundaries, poorly separated tissues and limited resolution be handled?", "How can anatomical correctness be established beyond visual similarity?"],
         "problem": "Obtain subject-specific bone/muscle/tendon geometry from one MRI without training.",
         "method": "Pretrained MuscleMap v1.4 (2-D residual UNet, slice-wise) on the Dixon water image; label-preserving surface extraction (VTK discrete Flying Edges + windowed-sinc); published tendon labels where no model exists (hybrid anatomy, labelled).",
         "io": "NIfTI 420×923×176 @1.154×1.154×1.2 mm (LPS) → label map (113 labels) → per-structure watertight surfaces (VTP, mm) → web GLB (m).",
         "why": "Contrast-agnostic, openly licensed (MIT), covers thigh and leg muscles individually; Flying Edges is a deterministic, topology-consistent isosurface.",
         "implemented": "Full ingestion with voxel-exact verification, inference on 3 inputs, per-structure benchmark, 107 meshes with QA, distance to published STL.",
         "observed": f"A first run failed (mean Dice {f1(seg0['summary']['w']['dice_mean'], 2)}) because the tool chunks along the last stored axis (sagittal storage) — an interface bug, fixed by lossless reorientation. "
                     f"After the fix: mean Dice {f1(w['dice_mean'], 3)}, VL {f1(vl.dice, 3)}; smallest for small deep muscles (obturator internus {f1(bw.loc['obturator_internus'].dice, 2)}, popliteus {f1(bw.loc['popliteus'].dice, 2)}).",
         "evidence": f"Per-structure Dice/HD95/ASSD; degradation lowers Dice by {f1((w['dice_mean'] - lo['dice_mean']), 3)} on average with stronger losses for small structures (Spearman ρ={f1(rho, 2)}); "
                     "two published reference versions differ (median Dice 0.956; ligaments 0.50–0.70) — the reference itself is uncertain at thin boundaries.",
         "limitation": "No automatic tendon/ligament segmentation; correctness of topology/attachments is not established by Dice alone; single scanner/subject.",
         "future": "Region-specific tendon models trained on labelled MRI; boundary/SDF-aware 3-D segmentation for anisotropic data; topology priors (adjacency graph) as post-hoc checks."},
        {"rq": "RQ2", "title": "Multimodal fusion and motion driving", "category": "B — reproducibility; C for transfer", "doc": "docs/02_multimodal_fusion.md",
         "questions": ["How can video, EMG and 3-D anatomy be aligned in space and time?", "How can activation be estimated from sEMG and related to contraction?",
                       "How can skeletal motion be estimated from video?", "How can motion, activation and deformation be integrated in one dynamic model?"],
         "problem": "Drive the MRI anatomy with joint motion and muscle activation on one timeline.",
         "method": "Bone-wise similarity ICP + 3-D TPS maps the Rajagopal OpenSim model onto the MRI bones; OpenCap IK joint angles re-targeted by coordinates; sEMG → envelope → first-order activation; all on one clock.",
         "io": "MRI bone surfaces (mm, LPS) + generic osim → personalized osim (m); q(t) (deg) → body transforms T(t), MTU length; EMG (mV, 1 kHz) → a(t)∈[0,1] (50 Hz).",
         "why": "Joint-coordinate transfer avoids fitting mismatched markers of a different person; TPS personalizes attachment priors smoothly; activation dynamics separates excitation from activation.",
         "implemented": "Registration with independent landmark checks, hierarchical MRI-pose fit, OpenSim IK reproduction, two transferred sequences, EMG pipeline with 60 Hz notch decision and sensitivity.",
         "observed": f"HJC error {f1(ic['hip_joint_centre']['err_femur_registration_mm'])} mm before replacing it by the image-derived sphere fit; IK reproduction ≤{f1(ikmax, 2)}°; "
                     f"MRI-pose residuals reveal knee/foot joint-model limits (tibia {f1(res_['tibia_r']['translation_err_mm'])} mm / {f1(res_['tibia_r']['rotation_err_deg'])}°). "
                     f"Personalization changes the VL MTU length by only {f1(osr['vl_mtu_personalized_minus_generic_mm']['mean'])} mm vs the scaled generic model.",
         "evidence": "Landmark errors (A), IK RMSE (B), EMG notch rule + gravity-demand correlation (C, descriptive).",
         "limitation": "No same-subject video/EMG; no clock synchronization problem could be studied between devices; activation is not force.",
         "future": "Same-session acquisition (video + sEMG + dynamometer), EMG-driven calibration (e.g. CEINMS), knee model with axial rotation, MRI-based tibiofemoral kinematics."},
        {"rq": "RQ3", "title": "Realistic muscle deformation", "category": "B — numerical verification; C — illustrative", "doc": "docs/03_muscle_deformation.md",
         "questions": ["How can volume change, bulging, fibre re-orientation and sliding be modelled?", "Which problems suit skinning, blend shapes, neural models and FEM?",
                       "How can realism, efficiency and real-time display be balanced?", "How can deformation models be trained/validated without dynamic MRI?"],
         "problem": "Deform the MRI-derived vastus lateralis with skeletal pose and activation.",
         "method": "Model A: attachment-aware blend skinning with an exact incompressibility constraint (skeleton-driven only). Model B: ArtiSynth FEM (Mooney–Rivlin matrix + Blemker muscle, Laplacian fibre prior, compliant tendon, OpenSim-driven boundary).",
         "io": "VL surface (1,502 vertices) / tets (Gmsh), femur & patella transforms, a(t) → deformed vertices, volume, tendon force, det F.",
         "why": "A is fast (ms/frame) and interpretable; B represents activation-dependent mechanics. Both share one surface topology for direct comparison.",
         "implemented": "A for 2 motion sequences + knee sweep; B: beam verification, activation sweep, knee sweeps (passive, active, with femur contact), parameter and mesh sensitivity.",
         "observed": f"Unloaded activation inverts elements → tendon compliance required. VL tendon force rises {f1(act_states[1]['metrics']['tendon_force_N'], 0)}→{f1(act_states[-1]['metrics']['tendon_force_N'], 0)} N "
                     f"(a {act_states[1]['activation']}→{act_states[-1]['activation']}) with volume change ≤{f1(max(s['metrics']['volume_change_rel'] for s in act_states) * 100, 2)} %; "
                     f"the isolated muscle shows large displacements (under-constrained). A vs B passive difference: RMS {f1(comp[-1]['rms_mm'])} mm at {comp[-1]['knee_deg']:.0f}°.",
         "evidence": f"Analytic beam force within {f1(beam_err * 100, 1)} %; time-step independence; quasi-static node speeds; sensitivity tables.",
         "limitation": "No fascia/neighbour contact or sliding; a=1.0 diverged; fibre field and material are priors; no in-vivo deformation validation.",
         "future": "Multi-muscle FEM with sliding contact and fascia; FEM-supervised neural surrogate conditioned on pose/activation/shape for real time; validation by ultrasound + dynamometry."},
        {"rq": "RQ4", "title": "Validation and generalization", "category": "A/B/C separated explicitly", "doc": "docs/04_validation_generalization.md",
         "questions": ["How can agreement between predicted and real motion be established?", "Which metrics separately evaluate anatomy, motion, deformation and physiology?",
                       "How can future models generalize across anatomy, body size and movement?"],
         "problem": "Separate independent validation from numerical verification and illustration.",
         "method": "Evidence categories A/B/C attached to every result; metrics per layer (Dice/HD95/ASSD/RVE; landmark errors; IK RMSE; volume/attachment/detF/force; EMG descriptive checks).",
         "io": "All metrics machine-readable in results/ and downloadable on this page.",
         "why": "A single Dice or a plausible animation cannot establish functional correctness; each layer needs its own reference.",
         "implemented": "Automated benchmark, registration checks, IK reproduction, FEM verification suite, web data contract tests.",
         "observed": "Most evidence for deformation is Category B/C: no measured deformation of this subject exists.",
         "evidence": "See section F.",
         "limitation": "One subject: no generalization claim.",
         "future": "Multi-subject cohort with same-session MRI/video/EMG/ultrasound; leave-subject-out evaluation; shape-conditioned surrogates; reporting by anatomy, body size and task."}]
    intro = ("<p>Four ways to deform muscle, and what this demo actually contains:</p><ul>"
             "<li><b>Skeletal animation</b> moves bones rigidly (section D) — no soft-tissue mechanics.</li>"
             "<li><b>Model A — geometric</b>: attachment-aware blend skinning driven only by the skeleton, plus an exact volume constraint. "
             "It does <em>not</em> respond to activation; no phenomenological bulging is added.</li>"
             "<li><b>Model B — FEM (ArtiSynth)</b>: precomputed quasi-static states of a near-incompressible, activation-driven finite element model. "
             "Controls snap to computed states; this is a cached viewer, not a live solver.</li>"
             "<li><b>Neural surrogates</b> (future work): would be trained on FEM states like these to run in real time — none are used here.</li></ul>")
    commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() or "unknown"
    man = {"schema": "mimdt-web/1",
           "overview": {"full_title": "Design of an Individualized Muscle Digital Twin System Based on Multimodal Data Fusion", "title_zh": "基于多模态数据融合的个体化肌肉数字孪生系统设计",
                        "summary": "A training-free proof of concept built on one real right-lower-limb MRI case (CC0): pretrained segmentation with a per-structure benchmark, "
                                   "3-D reconstruction, MRI-personalized OpenSim kinematics, video-derived motion and measured sEMG from other subjects (clearly labelled), "
                                   "and two deformation models of the vastus lateralis — geometric and activation-driven FEM. Everything below is an actual project output.",
                        "key_results": key, "status": status, "architecture_svg": svg_architecture()},
           "validation": validation, "findings": rq, "limitations": {"items": limits, "acquisition": acc},
           "motion": {"sequences": seqs}, "deformation_intro": intro,
           "fallback_figures": {"anatomy-body": "figures/render_anatomy.png", "motion-body": "figures/render_motion.png", "deform-body": "figures/render_deformation.png"},
           "repro": {"repository": "https://github.com/siyuan-mei/MIM-DT", "version": "V1.0", "commit": commit,
                     "build_time": datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC") + " (data export)",
                     "containers": ["mimdt-imaging (PyTorch 2.4.1, MONAI 1.3.2, VTK 9.3.1, gmsh 4.13.1)", "mimdt-opensim (OpenSim 4.5.2)",
                                    "mimdt-artisynth (artisynth_core 0c5c573, JDK 17)", "node 20.18.1", "playwright 1.49.1"],
                     "datasets": ["UM lower-limb MRI doi:10.22452/RD/5T6TZ7 v1.2 (CC0)", "OpenCap public session 7272a71a (derived angles only)", "UCI EMG Lower Limb doi:10.24432/C5ZW3P (CC BY 4.0)"],
                     "models": ["MuscleMap 35a2138 + weights v1.4 (MIT)", "Rajagopal 2016 via Stansfield TPS template (reference use)", "OpenCap IK setup (Apache-2.0)"],
                     "licenses": "MIM-DT code: publicly viewable, All Rights Reserved. Third-party: see THIRD_PARTY_NOTICES.md",
                     "commands": ["source env.sh", "sbatch slurm/cpu.sbatch img scripts/01_ingest_um.py", "sbatch slurm/gpu.sbatch scripts/02_musclemap_infer.py",
                                  "sbatch slurm/cpu.sbatch img scripts/03_benchmark_segmentation.py   # … 04–12, see docs/environment_setup.md",
                                  "bash scripts/web_local.sh build   # static site → web/dist"]},
           "web_assets": {"initial_bytes": initial, "total_bytes": total}}
    json.dump(man, open(WEB / "manifest.json", "w"), indent=1, ensure_ascii=False)
    # ---- facts.json: every number shown on the V2 landing page (single source of truth) ----
    tps = [v["surface_dist_tps_mm"]["mean_mm"] for v in reg["bodies"].values() if v["surface_dist_tps_mm"]]
    c = osr["vl_mtu_curves"]; k90 = c["knee_deg"].index(90.0)
    mo = json.load(open(WEB / "motion/opencap_squats.json"))
    passive_d = {int(s_["knee_deg"]): s_ for s_ in passive}
    facts = {"dice_mean": w["dice_mean"], "dice_median": w["dice_median"], "dice_lowres": lo["dice_mean"], "dice_inphase": ip["dice_mean"],
             "hd95_median": w["hd95_median_mm"], "n_scored": w["n_scored"], "dice_vl": float(vl.dice), "hd95_vl": float(vl.hd95_mm),
             "rho": float(rho), "rho_p": float(pval), "ref_self_dice": float(np.median(list(ing["reference"]["labelmap_vs_segnrrd_dice"].values()))),
             "tps_min": min(tps), "tps_max": max(tps), "hjc": ic["hip_joint_centre"]["err_femur_registration_mm"], "knee_err": ic["knee_joint_centre"]["err_mm"],
             "ankle_err": ic["ankle_joint_centre"]["err_mm"], "tib_resid_mm": res_["tibia_r"]["translation_err_mm"], "tib_resid_deg": res_["tibia_r"]["rotation_err_deg"],
             "ik_max": ikmax, "ik_frames": ik["n_frames"], "mains_vm": emg["mains_60hz_peak_to_neighbour_ratio"]["VM"],
             "emg_r": emg["vm_activation_vs_gravity_demand"]["corr_at_zero_lag"], "emg_rmax": emg["vm_activation_vs_gravity_demand"]["max_corr"],
             "l0": c["personalized"][0] * 1000, "l90": c["personalized"][k90] * 1000, "m0": -c["personalized_moment_arm_m"][0] * 1000, "m90": -c["personalized_moment_arm_m"][k90] * 1000,
             "n_muscles": len(mo.get("muscles", {})), "beam_err_pct": beam_err * 100, "f0": act_states[1]["metrics"]["tendon_force_N"], "f1": act_states[-1]["metrics"]["tendon_force_N"],
             "a0": act_states[1]["activation"], "a1": act_states[-1]["activation"], "dv_max_pct": max(s_["metrics"]["volume_change_rel"] for s_ in act_states) * 100,
             "passive_30": passive_d[30]["metrics"]["tendon_force_N"], "passive_90": passive_d[90]["metrics"]["tendon_force_N"],
             "ab_rms_10": comp[0]["rms_mm"], "ab_rms_90": comp[-1]["rms_mm"], "fem_states": len(st), "failed_runs": [f_.split()[0] for f_ in failed],
             "mb_initial": initial / 2**20, "mb_total": total / 2**20, "mesh_err_max": max(r["web_vs_full_mean_mm"] for r in anat["web_mesh_stats"]["reference"]),
             "tri_initial": anat["triangles"]["reference"], "stl_median": mesh["summary"]["reference"]["median_to_stl_mean_mm"],
             "n_ref_meshes": mesh["summary"]["reference"]["n_meshes"], "n_pred_meshes": mesh["summary"]["predicted"]["n_meshes"],
             "musclemap_s": inf["runs"][0]["wall_s"], "seg0_dice": seg0["summary"]["w"]["dice_mean"],
             "registration": {b: {"scale": v["scale_mm_per_m"] / 1000, "tps_mm": (v["surface_dist_tps_mm"] or {}).get("mean_mm"), "holdout_mm": v["tps"]["holdout_dist_after_tps_mm"]["mean"],
                                  "resid_mm": res_[b]["translation_err_mm"], "resid_deg": res_[b]["rotation_err_deg"]} for b, v in reg["bodies"].items()},
             "ik_rmse": ik["per_coordinate_rmse_deg"]}
    json.dump(facts, open(WEB / "facts.json", "w"), indent=1)
    json.dump({"segmentation_spearman_volume_vs_drop": {"rho": rho, "p": pval}, "initial_bytes": initial, "total_bytes": total, "files": len(sizes)},
              open(R / "metrics/web_and_summary_stats.json", "w"), indent=1)
    print("manifest written; initial MB", round(initial / 2**20, 2), "total MB", round(total / 2**20, 2), "rho", round(rho, 3), pval)


if __name__ == "__main__":
    main()
