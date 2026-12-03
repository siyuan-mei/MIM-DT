"""V2 — Transparent resource planning for MIM-DT Levels 1–3.

All future quantities are PLANNING ASSUMPTIONS (labelled as such), not statistically justified sample sizes or
commercial quotations. Compute estimates are extrapolated from MEASURED prototype runtimes (results/*).
Outputs: docs/project_management.md and web/public/demo-data/planning.json.
Run on a login node is acceptable (pure arithmetic, < 1 s)."""
import json, math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
R = ROOT / "results"


def measured():
    fem = json.load(open(R / "deformation/fem_summary.json")); geo = json.load(open(R / "deformation/geometric_model.json"))
    ik = json.load(open(R / "motion/opensim_report.json"))["opencap_ik_reproduction"]
    act = [float(l.split("wall_s=")[1].split()[0]) for l in fem["vl_runs_index"] if l.startswith("act_a") and "FAILED" not in l]
    knee = [float(l.split("wall_s=")[1].split()[0]) for l in fem["vl_runs_index"] if l.startswith("knee_a") and "FAILED" not in l]
    return {"musclemap_gpu_s_per_volume": 46.0, "ingest_cpu_min": 5.0, "mesh_cpu_s_67_structures": 20.0, "registration_cpu_s": 81.0,
            "opensim_job_s": 19.0, "ik_s_per_trial_198_frames": ik["runtime_s"], "geometric_ms_per_frame": geo["sequences"]["opencap_squats"]["runtime_ms_per_frame"]["mean"],
            "fem_s_per_activation_state_8cores": sum(act) / len(act), "fem_s_per_knee_sweep_8cores": sum(knee) / len(knee),
            "web_initial_MB": json.load(open(R / "metrics/web_and_summary_stats.json"))["initial_bytes"] / 2**20,
            "source": "Slurm jobs 1532353 (MuscleMap, H100), 1532249 (ingest), 1532371 (meshes), 1532428 (registration), 1532446 (OpenSim), 1532488 (FEM), 1532487 (geometric)"}


A = {  # ---------------- planning assumptions (illustrative; adjust per protocol) ----------------
    "levels": {
        "L1": {"name": "Current proof of concept", "subjects": 1, "status": "implemented (one MRI case; motion/EMG cross-subject)"},
        "L2": {"name": "Same-subject multimodal pilot", "subjects": 5, "status": "planned"},
        "L3": {"name": "Multi-subject validated system", "subjects": 30, "status": "planned"}},
    "per_subject": {"mri_exams": 1, "mri_series": 4, "mri_series_MB": 60, "multi_pose_mri_exams": 1, "multi_pose_poses": 3,
                    "sessions": 2, "trials": 24, "trial_duration_s": 20, "cameras": 4, "fps": 60, "video_Mbps": 20,
                    "emg_channels": 16, "emg_fs": 2000, "emg_bytes": 4, "mocap_markers": 40, "mocap_fs": 200,
                    "ultrasound_clips": 24, "ultrasound_clip_MB": 150, "dynamometer_trials": 12},
    "processed_factor": 1.5, "fem_states_per_subject": 400, "fem_state_MB": 0.2, "checkpoint_GB_per_subject": 5,
    "backup_copies": 2, "archive_overhead": 0.2,
    "annotation_hours": {  # per subject: manual vs model-assisted correction (assumptions)
        "bone segmentation review": (6, 1.5), "individual muscle segmentation correction": (40, 10), "tendon / aponeurosis segmentation": (10, 6),
        "anatomical landmarks": (2, 1), "muscle attachment areas (MRI + ultrasound)": (6, 4), "functional correspondence check (OpenSim ↔ MRI)": (3, 2),
        "EMG channel ↔ muscle mapping and QC": (2, 1.5), "video / mocap QC": (3, 2), "synchronization verification": (2, 1)},
    "expert_review_hours_per_subject": 4,
    "not_from_imaging_alone": ["muscle fibre directions (needs DTI or ultrasound)", "active/passive material parameters (needs mechanical tests)",
                               "excitation–force relation (needs EMG + dynamometry)", "tendon slack length / stiffness (needs force + ultrasound)",
                               "precise insertion footprints of thin aponeuroses at 1 mm MRI"],
    "rates_EUR": {"mri_exam": (400, 600, 900), "lab_session": (300, 500, 800), "ultrasound_session": (150, 250, 400),
                  "participant_compensation": (50, 80, 120), "annotator_hour": (20, 30, 45), "expert_hour": (80, 120, 180),
                  "researcher_FTE_month": (5000, 6500, 8000), "cpu_core_hour": (0.01, 0.02, 0.04), "gpu_hour": (1.0, 2.0, 3.5),
                  "storage_TB_year": (20, 40, 80)},
    "work_packages": [
        ("WP1", "Data acquisition & QA", [], 8, "same-session MRI + video + mocap + sEMG + dynamometer + ultrasound for L2 subjects", "all streams synchronised (trigger), clock offset < 2 ms verified"),
        ("WP2", "Personalized anatomical reconstruction", ["WP1"], 6, "corrected bone/muscle/tendon segmentations, meshes, landmarks", "Dice ≥ 0.85 large muscles vs expert; watertight meshes"),
        ("WP3", "Multimodal calibration & synchronization", ["WP1"], 5, "camera calibration, IK vs mocap, EMG timing", "video-IK knee RMSE vs mocap reported; EMD estimated separately from clock offset"),
        ("WP4", "Musculoskeletal & neuromuscular modelling", ["WP2", "WP3"], 6, "subject models, EMG-driven force estimation", "knee moment from EMG within 20 % RMS of dynamometer"),
        ("WP5", "3-D biomechanical simulation", ["WP2", "WP4"], 8, "multi-muscle FEM with aponeuroses, contact, calibrated materials", "a = 1.0 converges; ultrasound thickness error ≤ inter-session variability"),
        ("WP6", "Acceleration & interactive deployment", ["WP5"], 5, "FEM-supervised surrogate, browser demo", "held-out surface error < 2 mm; ≥ 30 fps measured on an integrated-GPU laptop"),
        ("WP7", "Validation & generalization", ["WP4", "WP5", "WP6"], 6, "leave-subject-out evaluation, report", "per-layer metrics for all subjects; generalization gaps quantified")],
    "roles": [  # (role, FTE-months L2, FTE-months L3, core/part-time, can combine with)
        ("Medical imaging & ML researcher", 6, 18, "core", "scientific software engineer"),
        ("Biomechanics / musculoskeletal modelling specialist", 6, 18, "core", "FEM work in WP5"),
        ("Scientific software engineer", 4, 12, "core", "imaging researcher"),
        ("Frontend & visualization engineer", 1.5, 4, "part-time", "software engineer"),
        ("Clinical / anatomical expert", 0.5, 2, "part-time expert", "—"),
        ("Data acquisition & annotation staff", 3, 12, "part-time", "—"),
        ("Validation & QA support", 1, 4, "part-time", "biomechanics specialist")],
}


def plan():
    m = measured(); p = A["per_subject"]; out = {"measured": m, "assumptions": A, "levels": {}}
    for L, cfg in A["levels"].items():
        n = cfg["subjects"]
        if L == "L1":
            out["levels"][L] = {"subjects": 1, "note": "actual prototype data volume", "raw_GB": 0.6, "processed_GB": 4, "compute": {"gpu_h": round(3 * m["musclemap_gpu_s_per_volume"] / 3600, 3),
                                "cpu_core_h": round((m["ingest_cpu_min"] * 60 * 16 + m["mesh_cpu_s_67_structures"] * 32 + m["registration_cpu_s"] * 8 + 25 * m["fem_s_per_activation_state_8cores"] * 8) / 3600, 1)}}
            continue
        video_GB = n * p["trials"] * p["cameras"] * p["trial_duration_s"] * p["video_Mbps"] / 8 / 1000
        emg_GB = n * p["trials"] * p["emg_channels"] * p["emg_fs"] * p["trial_duration_s"] * p["emg_bytes"] / 1e9
        mocap_GB = n * p["trials"] * p["mocap_markers"] * 3 * p["mocap_fs"] * p["trial_duration_s"] * 4 / 1e9
        mri_GB = n * (p["mri_exams"] * p["mri_series"] + p["multi_pose_mri_exams"] * p["multi_pose_poses"]) * p["mri_series_MB"] / 1000
        us_GB = n * p["ultrasound_clips"] * p["ultrasound_clip_MB"] / 1000
        raw = video_GB + emg_GB + mocap_GB + mri_GB + us_GB
        processed = raw * A["processed_factor"]
        sim = n * (A["fem_states_per_subject"] * A["fem_state_MB"] / 1000 + A["checkpoint_GB_per_subject"])
        primary = raw + processed + sim
        backup = primary * A["backup_copies"] * (1 + A["archive_overhead"])
        gpu_h = n * (p["mri_exams"] + p["multi_pose_mri_exams"] * p["multi_pose_poses"]) * m["musclemap_gpu_s_per_volume"] * 3 / 3600  # ×3 variants/TTA margin
        cpu_model = n * (m["ingest_cpu_min"] * 60 * 16 + m["mesh_cpu_s_67_structures"] * 32 + m["registration_cpu_s"] * 8 + m["opensim_job_s"] * 8) / 3600
        cpu_ik = n * p["trials"] * m["ik_s_per_trial_198_frames"] * (p["trial_duration_s"] * 60 / 198) / 3600
        # FEM: multi-muscle model assumed 10× a single-VL state; 400 states / subject (8 cores each)
        cpu_fem = n * A["fem_states_per_subject"] * m["fem_s_per_activation_state_8cores"] * 10 * 8 / 3600
        gpu_surrogate_h = 200 if L == "L3" else 50  # future scenario (training NOT part of V1)
        ann = {k: (n * v[0], n * v[1]) for k, v in A["annotation_hours"].items()}
        ann_manual = sum(v[0] for v in ann.values()); ann_assisted = sum(v[1] for v in ann.values())
        expert = n * A["expert_review_hours_per_subject"]
        R_ = A["rates_EUR"]; roles = A["roles"]
        fte = sum(r[1] if L == "L2" else r[2] for r in roles)
        def cost(i):
            acq = n * (R_["mri_exam"][i] * (p["mri_exams"] + p["multi_pose_mri_exams"]) + R_["lab_session"][i] * p["sessions"] + R_["ultrasound_session"][i] + R_["participant_compensation"][i] * p["sessions"])
            annot = ann_assisted * R_["annotator_hour"][i] + expert * R_["expert_hour"][i]
            pers = fte * R_["researcher_FTE_month"][i]
            comp = (cpu_model + cpu_ik + cpu_fem) * R_["cpu_core_hour"][i] + (gpu_h + gpu_surrogate_h) * R_["gpu_hour"][i]
            stor = (primary + backup) / 1000 * R_["storage_TB_year"][i] * (1 if L == "L2" else 2)
            deploy = 500 * (1 if L == "L2" else 2)
            direct = acq + annot + comp + stor + deploy
            sub = direct + pers
            return {"data_acquisition": acq, "annotation_expert_review": annot, "compute": comp, "storage": stor, "deployment_maintenance": deploy,
                    "direct_expenses_subtotal": direct, "internal_personnel_effort": pers, "contingency_15pct": 0.15 * sub, "total": 1.15 * sub,
                    "in_kind": "dynamometer, mocap lab, ultrasound device, HPC (NHR@FAU) — existing institutional infrastructure, not costed"}
        out["levels"][L] = {"subjects": n, "storage_GB": {"video": video_GB, "emg": emg_GB, "mocap": mocap_GB, "mri": mri_GB, "ultrasound": us_GB, "raw_total": raw,
                                                           "processed": processed, "simulation_checkpoints": sim, "primary_total": primary, "backup_archive": backup},
                            "compute": {"gpu_h_segmentation": gpu_h, "cpu_core_h_model_construction": cpu_model, "cpu_core_h_ik": cpu_ik,
                                        "cpu_core_h_fem": cpu_fem, "gpu_h_future_surrogate": gpu_surrogate_h},
                            "annotation_h": {"manual": ann_manual, "model_assisted": ann_assisted, "expert_review": expert, "items": ann},
                            "fte_months": fte, "budget_EUR": {k: cost(i) for i, k in enumerate(["low", "expected", "high"])}}
    # critical path through WPs (durations in weeks, dependencies)
    finish = {}
    for wp, name, deps, dur, *_ in A["work_packages"]:
        start = max([finish[d] for d in deps], default=0); finish[wp] = start + dur
    out["schedule"] = {wp: {"start_w": finish[wp] - dur, "end_w": finish[wp]} for wp, name, deps, dur, *_ in A["work_packages"]}
    end = max(finish.values()); cp = []; cur = max(finish, key=finish.get)
    while cur:
        cp.append(cur); deps = next(w[2] for w in A["work_packages"] if w[0] == cur)
        cur = max(deps, key=lambda d: finish[d]) if deps else None
    out["critical_path"] = list(reversed(cp)); out["total_weeks"] = end
    # ---- 12-week PoC ----
    wps = POC["wps"]; endw = {w[0]: w[4] for w in wps}
    cp2, cur = [], max(endw, key=endw.get)
    while cur:
        cp2.append(cur); deps = next(w[2] for w in wps if w[0] == cur); cur = max(deps, key=lambda d: endw[d]) if deps else None
    fte = POC["team_fte"]; weeks = 12
    # subjects(2) x arms(2) x trials(10) trajectories, measured single-VL cost x assumed multi-muscle factor (planning assumption)
    core_h = POC["fem_trajectories"] * POC["fem_s_per_trajectory_4threads"] * POC["multi_muscle_cost_factor"] * 4 / 3600
    R_ = A["rates_EUR"]
    pw = {k: v * weeks for k, v in fte.items()}
    pers = [sum(pw.values()) / 4.33 * R_["researcher_FTE_month"][i] for i in range(3)]
    acq = [2 * (R_["mri_exam"][i] * 2 + R_["lab_session"][i] * 2 + R_["ultrasound_session"][i] + R_["participant_compensation"][i] * 2) for i in range(3)]
    ann = [40 * R_["annotator_hour"][i] + 16 * R_["expert_hour"][i] for i in range(3)]
    comp = [core_h * R_["cpu_core_hour"][i] + 20 * R_["gpu_hour"][i] for i in range(3)]
    out["poc"] = {"weeks": weeks, "wps": wps, "critical_path": list(reversed(cp2)), "person_weeks": pw, "person_weeks_total": sum(pw.values()),
                  "compute": {"cpu_core_h_fem_states": core_h, "fem_basis": "2 subjects x 2 arms x 10 trials x 491 s (measured, 4 threads, single VL, E17) x 10 (assumed multi-muscle factor)", "gpu_h_segmentation_and_optional_tests": 20, "storage_TB": 0.5},
                  "budget_EUR": {b: {"personnel_internal": pers[i], "pilot_acquisition_direct": acq[i], "annotation_expert_direct": ann[i], "compute_direct": comp[i],
                                     "contingency_15pct": 0.15 * (pers[i] + acq[i] + ann[i] + comp[i]), "total": 1.15 * (pers[i] + acq[i] + ann[i] + comp[i])}
                                 for i, b in enumerate(["low", "expected", "high"])},
                  "note": "Ethics approval and MRI/lab access may not be obtainable within 12 weeks; P4/P5 then fall back to public multimodal data (explicitly cross-subject)."}
    return out


POC = {  # V4: 12-week PoC revised against the CURRENT implementation (single-VL contact FEM, trajectory runs, web release exist)
    "team_fte": {"Medical imaging & ML researcher": 1.0, "Biomechanics / FEM specialist": 1.0, "Scientific software engineer": 0.4,
                 "Frontend / visualization": 0.1, "Anatomical / clinical expert": 0.15, "Acquisition & annotation staff": 0.3},
    "wps": [  # id, name, deps, start_w (1-based), end_w, deliverable, acceptance test, external dependency / go-no-go
        ("P0", "Protocol, ethics submission, lab and MRI booking", [], 1, 2, "acquisition protocol + ethics application", "submitted; approval date known by week 2 (go/no-go for P4)", "ethics board (may exceed 12 weeks)"),
        ("P1", "Insertions, tendon and aponeurosis labels on the existing MRI case", [], 1, 3, "expert-marked VL insertions; quadriceps tendon + VL aponeurosis meshes", "agreement with the expert ≥ measured inter-rater agreement on the same slices", "expert 8–12 h"),
        ("P2", "Coupled VL–VI(–RF) FEM from the existing single-VL contact model (M3)", ["P1"], 3, 6, "full UCI trial solved for both arms (a(t) and a = 0)", "complete trace, no inverted element, worst-J and contact gates of the V4 investigation; dt/mesh refinement differences < 10 % of the paired effect", "—"),
        ("P3", "EMG-to-activation calibration on public data with EMG, MVC and joint moments", [], 3, 7, "calibrated excitation–activation–force chain", "held-out-trial knee moment error reported against the dataset's own inverse-dynamics moments", "public dataset access"),
        ("P4", "Pilot acquisition (1–2 subjects), only if approved", ["P0"], 6, 8, "same-session MRI, calibrated video, VL+VM sEMG with MVC, ultrasound, dynamometer", "all streams on one trigger; measured clock offset and its uncertainty reported", "ethics approval, MRI and lab slots"),
        ("P5", "Same-subject integration and validation", ["P2", "P3", "P4"], 8, 11, "subject-specific twin + validation report", "rigid, activation-off and activated predictions vs blinded ultrasound VL thickness/CSA in a registered plane, against test–retest repeatability", "P4 data (else public multimodal data, labelled)"),
        ("P6", "Trajectory state store + reduced baseline inside the covered (q, a) domain", ["P2"], 7, 10, "solved trajectories for all pilot trials; PCA/lookup baseline", "held-out-trajectory surface error below the mesh-refinement difference", "—"),
        ("P7", "Release, QA and report update", ["P5", "P6"], 11, 12, "versioned release + technical report", "deployed SHA verified; every reported number linked to a run ID; performance re-measured with the V4 protocol", "—")],
    # compute: per-trajectory FEM measured in V3 (E17: 491 s for the 15.3 s full UCI trial on 4 solver threads, single VL)
    "fem_trajectories": 2 * 2 * 10, "fem_s_per_trajectory_4threads": 491.0, "multi_muscle_cost_factor": 10,
    "fem_states": 0,
}


def fmt(x, d=0):
    return f"{x:,.{d}f}"


def write_md(P):
    L2, L3 = P["levels"]["L2"], P["levels"]["L3"]; m = P["measured"]; A_ = P["assumptions"]
    s = ["# Project management and resource planning", "",
         "> Generated by `scripts/15_project_planning.py`. **Future quantities are planning assumptions** (illustrative cohort sizes, unit costs and",
         "> effort rates), not statistically justified sample sizes or vendor quotations. Compute is extrapolated from **measured** prototype runtimes.", "",
         "## 1. Scope levels", "| Level | Description | Subjects | Status |", "|---|---|---|---|"]
    for k, v in A_["levels"].items(): s.append(f"| {k} | {v['name']} | {v['subjects']} | {v['status']} |")
    s += ["", "## 2. Measured prototype runtimes (basis for extrapolation)", "| Quantity | Value |", "|---|---|"]
    s += [f"| MuscleMap inference per volume (1× H100) | {m['musclemap_gpu_s_per_volume']:.0f} s |", f"| Ingestion (16 cores) | {m['ingest_cpu_min']:.0f} min |",
          f"| 67 surface meshes + QA (32 cores) | {m['mesh_cpu_s_67_structures']:.0f} s |", f"| Bone registration + TPS (8 cores) | {m['registration_cpu_s']:.0f} s |",
          f"| OpenSim IK, 198 frames | {m['ik_s_per_trial_198_frames']:.1f} s |", f"| Geometric deformation | {m['geometric_ms_per_frame']:.1f} ms/frame |",
          f"| FEM, single VL, one activation state (8 cores) | {m['fem_s_per_activation_state_8cores']:.0f} s |", f"| FEM, 0–90° knee sweep (8 cores) | {m['fem_s_per_knee_sweep_8cores']:.0f} s |",
          f"| Web demo initial download | {m['web_initial_MB']:.1f} MB |", "", f"Source: {m['source']}.", ""]
    p = A_["per_subject"]
    s += ["## 3. Data requirements (per subject, assumptions)", "| Item | Value |", "|---|---|"] + [f"| {k} | {v} |" for k, v in p.items()]
    s += ["", "Formulas:", "```",
          "video_GB  = N × trials × cameras × duration_s × bitrate_Mbps / 8 / 1000",
          "emg_GB    = N × trials × channels × fs × duration_s × bytes / 1e9",
          "mocap_GB  = N × trials × markers × 3 × fs × duration_s × 4 / 1e9",
          "mri_GB    = N × (exams × series + multi_pose_exams × poses) × series_MB / 1000",
          "processed = raw × 1.5 ;  simulation = N × (FEM_states × 0.2 MB + 5 GB checkpoints)",
          "backup    = primary × copies(2) × (1 + archive_overhead 0.2)", "```", "",
          "| Storage (GB) | L2 (N=5) | L3 (N=30) |", "|---|---|---|"]
    for k in L2["storage_GB"]: s.append(f"| {k} | {fmt(L2['storage_GB'][k], 1)} | {fmt(L3['storage_GB'][k], 1)} |")
    s += ["", "## 4. Annotation and curation (hours; manual vs model-assisted correction)", "| Task | per subject manual / assisted | L2 assisted | L3 assisted |", "|---|---|---|---|"]
    for k, v in A_["annotation_hours"].items(): s.append(f"| {k} | {v[0]} / {v[1]} | {fmt(L2['annotation_h']['items'][k][1])} | {fmt(L3['annotation_h']['items'][k][1])} |")
    s += [f"| **Total annotation** | | {fmt(L2['annotation_h']['model_assisted'])} (manual {fmt(L2['annotation_h']['manual'])}) | {fmt(L3['annotation_h']['model_assisted'])} (manual {fmt(L3['annotation_h']['manual'])}) |",
          f"| **Expert review** | 4 h | {fmt(L2['annotation_h']['expert_review'])} | {fmt(L3['annotation_h']['expert_review'])} |", "",
          "Engineering automation effort (model-assisted tooling, QA scripts) is counted in the software-engineer FTE (§6), not in annotation hours.", "",
          "Not obtainable from the imaging modality alone: " + "; ".join(A_["not_from_imaging_alone"]) + ".", "",
          "## 5. Work packages and schedule", "| WP | Name | Depends on | Weeks | Start–end (week) | Deliverable | Acceptance |", "|---|---|---|---|---|---|---|"]
    for wp, name, deps, dur, deliv, acc in A_["work_packages"]:
        sc = P["schedule"][wp]; s.append(f"| {wp} | {name} | {', '.join(deps) or '—'} | {dur} | {sc['start_w']}–{sc['end_w']} | {deliv} | {acc} |")
    s += ["", f"Critical path: **{' → '.join(P['critical_path'])}** ({P['total_weeks']} weeks for one pilot cycle; dependent WPs are sequential, WP2 and WP3 can overlap).", "",
          "Major risks: (1) same-session synchronized multimodal acquisition (ethics, scheduling, trigger hardware); (2) independent deformation validation",
          "(ultrasound + dynamometry, optional multi-pose MRI); (3) FEM robustness at full activation (multi-muscle constraints); (4) expert time for tendon/aponeurosis",
          "labels. **GPU time is not the bottleneck**: all GPU work of the prototype took ~2 min on one H100; the binding constraints are synchronized same-subject",
          "data and independent validation measurements.", "",
          "## 5b. 12-week PoC plan (anchored to the current V1 implementation)", "| WP | Task | Depends on | Weeks | Deliverable | Acceptance test | External dependency |", "|---|---|---|---|---|---|---|"]
    for w in P["poc"]["wps"]: s.append(f"| {w[0]} | {w[1]} | {', '.join(w[2]) or '—'} | {w[3]}–{w[4]} | {w[5]} | {w[6]} | {w[7]} |")
    s += [f"", f"PoC critical path: **{' → '.join(P['poc']['critical_path'])}**. {P['poc']['note']}",
          f"Personnel: {fmt(P['poc']['person_weeks_total'], 1)} person-weeks (" + ", ".join(f"{k} {v:.1f}" for k, v in P['poc']['person_weeks'].items()) + ").",
          f"Compute: {fmt(P['poc']['compute']['cpu_core_h_fem_states'])} CPU core-hours for 2,000 multi-muscle FEM states (10× the measured single-VL cost), ~20 GPU-hours, 0.5 TB storage.",
          "PoC budget (EUR, illustrative): " + "; ".join(f"{b}: total {P['poc']['budget_EUR'][b]['total'] / 1000:,.0f}k (direct {(P['poc']['budget_EUR'][b]['pilot_acquisition_direct'] + P['poc']['budget_EUR'][b]['annotation_expert_direct'] + P['poc']['budget_EUR'][b]['compute_direct']) / 1000:,.0f}k)" for b in ['low', 'expected', 'high']) + ".", "",
          "## 6. Human resources (FTE-months)", "| Role | L2 | L3 | Type | Can be combined with |", "|---|---|---|---|---|"]
    for r in A_["roles"]: s.append(f"| {r[0]} | {r[1]} | {r[2]} | {r[3]} | {r[4]} |")
    s += [f"| **Total** | {fmt(L2['fte_months'], 1)} | {fmt(L3['fte_months'], 1)} | | |", "",
          "## 7. Computing (core-hours / GPU-hours)", "| Item | L1 measured | L2 | L3 |", "|---|---|---|---|",
          f"| GPU segmentation | {P['levels']['L1']['compute']['gpu_h']} h | {fmt(L2['compute']['gpu_h_segmentation'], 2)} h | {fmt(L3['compute']['gpu_h_segmentation'], 2)} h |",
          f"| CPU model construction | incl. below | {fmt(L2['compute']['cpu_core_h_model_construction'], 1)} | {fmt(L3['compute']['cpu_core_h_model_construction'], 1)} |",
          f"| CPU inverse kinematics | — | {fmt(L2['compute']['cpu_core_h_ik'], 1)} | {fmt(L3['compute']['cpu_core_h_ik'], 1)} |",
          f"| CPU FEM (multi-muscle assumed 10× single VL; 400 states/subject) | {P['levels']['L1']['compute']['cpu_core_h']} (all CPU) | {fmt(L2['compute']['cpu_core_h_fem'])} | {fmt(L3['compute']['cpu_core_h_fem'])} |",
          f"| GPU future surrogate training (scenario only) | 0 | {L2['compute']['gpu_h_future_surrogate']} | {L3['compute']['gpu_h_future_surrogate']} |",
          "| Online visualization | static site, client GPU only | same | same |", "",
          "Cost separation: subject-specific model construction is a one-off per subject; per-motion cost is IK + geometric playback (seconds);",
          "offline FEM data generation dominates CPU use and is embarrassingly parallel across states (Slurm arrays); online use needs no server compute.", "",
          "## 8. Budget (EUR, illustrative planning rates — not quotations)", "| Category | L2 low / expected / high | L3 low / expected / high |", "|---|---|---|"]
    k_ = lambda x: "<1k" if x < 1000 else f"{x / 1000:,.0f}k"
    for k in L2["budget_EUR"]["low"]:
        if k == "in_kind": continue
        s.append(f"| {k} | " + " / ".join(k_(L2['budget_EUR'][b][k]) for b in ['low', 'expected', 'high']) + " | " +
                 " / ".join(k_(L3['budget_EUR'][b][k]) for b in ['low', 'expected', 'high']) + " |")
    s.append(f"| in-kind (not costed) | {L2['budget_EUR']['low']['in_kind']} | same |")
    s += ["", "Rates used (EUR): " + "; ".join(f"{k} {v[0]}/{v[1]}/{v[2]}" for k, v in A_["rates_EUR"].items()) + ".",
          "Personnel is internal effort valued at the FTE rate; dynamometer, mocap lab and HPC (NHR) are assumed **in-kind** institutional resources.",
          "Totals are rounded planning figures; do not read them as precise.", "",
          "## 9. Milestones and success criteria",
          "1. Anatomical reconstruction passes geometric QA (watertight, Dice ≥ 0.85 for large muscles vs expert) — *achieved for L1 (0.838 mean, 38 structures)*.",
          "2. Same-subject spatial registration (MRI ↔ mocap markers) established — L2.",
          "3. Video, mocap and EMG temporally synchronized (< 2 ms) — L2.",
          "4. Functional anatomical correspondence verified (HJC, moment arms vs imaging) — partially in L1 (HJC 9.7 mm before correction).",
          "5. Musculoskeletal motion drives the anatomical model — *achieved for L1 (cross-subject)*.",
          "6. Activation-dependent deformation numerically demonstrated — *achieved for L1 up to a = 0.75*.",
          "7. Independent physiological / imaging validation (ultrasound, dynamometer) — L2.",
          "8. Interactive performance measured on a standard laptop — open.",
          "9. Multi-subject robustness evaluated — L3."]
    (ROOT / "docs/project_management.md").write_text("\n".join(s) + "\n")


if __name__ == "__main__":
    P = plan(); write_md(P)
    (ROOT / "web/public/demo-data").mkdir(parents=True, exist_ok=True)
    json.dump(P, open(ROOT / "web/public/demo-data/planning.json", "w"), indent=1, default=float, ensure_ascii=False)
    L2, L3 = P["levels"]["L2"], P["levels"]["L3"]
    print("critical path", P["critical_path"], P["total_weeks"], "weeks")
    print("L2 storage primary GB", round(L2["storage_GB"]["primary_total"]), "L3", round(L3["storage_GB"]["primary_total"]))
    print("L2 budget expected", round(L2["budget_EUR"]["expected"]["total"]), "L3", round(L3["budget_EUR"]["expected"]["total"]))
    print("L3 cpu fem core-h", round(L3["compute"]["cpu_core_h_fem"]), "gpu seg h", round(L3["compute"]["gpu_h_segmentation"], 2))
