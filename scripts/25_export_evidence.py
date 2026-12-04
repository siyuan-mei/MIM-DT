"""V4 homepage evidence table: effect sizes of one-factor changes vs numerical sensitivities, read from result files
(no number typed by hand). Output: web/public/demo-data/evidence.json. Each row names its source file/key and experiment."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; R = ROOT / "results/deformation"
A = json.load(open(R / "paired_anchor.json")); T = json.load(open(R / "fem_traj_traj_m3.json")); C = json.load(open(R / "fem_convergence_m3.json"))
cmp = {c["pair"]: c["max_rms_mm"] for c in T["comparisons"]}
sec = lambda tag: T["runs"][tag]["sections_first_last"][-1]["h50"]
s0, s9 = sec("M3_st_k25_a0.0"), sec("M3_st_k25_a0.9"); lu = T["loading_vs_unloading"]["M3_uci_full"]
rows = [
  {"id": "act_cycle", "kind": "effect", "factor": ["activation proxy on vs off, same recorded knee trajectory", "激活代理开/关，相同记录膝轨迹"],
   "measure": ["rigid-aligned all-vertex RMS, max over the cycle (median)", "刚性对齐后全顶点 RMS，周期内最大值（中位数）"],
   "value": f'{A["peak"]["rms_mm"]:.1f} mm ({A["rms_mm_median"]:.1f} mm)', "src": "results/deformation/paired_anchor.json", "exp": "E17"},
  {"id": "act_static", "kind": "effect", "factor": ["a = 0 vs 0.9 at a fixed 25° knee angle", "固定膝角 25° 时 a = 0 与 0.9"],
   "measure": ["mid-belly CSA · thickness", "肌腹中部 CSA · 厚度"],
   "value": f'{s0["csa_cm2"]:.1f} → {s9["csa_cm2"]:.1f} cm² · {s0["thickness_mm"]:.1f} → {s9["thickness_mm"]:.1f} mm', "src": "results/deformation/fem_traj_traj_m3.json runs.*.sections_first_last[-1].h50", "exp": "E20"},
  {"id": "knee", "kind": "effect", "factor": ["knee 25° vs 70°, same a = 0.4", "膝角 25° 与 70°，相同 a = 0.4"],
   "measure": ["rigid-aligned all-vertex RMS", "刚性对齐后全顶点 RMS"], "value": f'{cmp["M3_st_k25_a0.4:M3_st_k70_a0.4"]:.1f} mm', "src": "results/deformation/fem_traj_traj_m3.json comparisons", "exp": "E20"},
  {"id": "dt", "kind": "numerics", "factor": ["time step 2 ms vs 1 ms (cycle)", "时间步长 2 ms 与 1 ms（周期）"], "measure": ["surface RMS, max over frames", "表面 RMS，各帧最大值"],
   "value": f'{C["timestep_2ms_vs_1ms_uci_cycle"]["surface_rms_mm_max"]:.2f} mm', "src": "results/deformation/fem_convergence_m3.json", "exp": "E21"},
  {"id": "mesh", "kind": "numerics", "factor": ["mesh h = 6 mm vs 4 mm (25°, a = 0.9)", "网格 h = 6 mm 与 4 mm（25°，a = 0.9）"], "measure": ["surface RMS", "表面 RMS"],
   "value": f'{C["mesh_h6_vs_h4_st_k25_a0.9"]["surface_rms_mm_max"]:.1f} mm', "src": "results/deformation/fem_convergence_m3.json", "exp": "E21"},
  {"id": "hyst", "kind": "numerics", "factor": ["rising vs falling activation at the same (q, a)", "相同 (q, a) 下激活上升与下降"], "measure": [f'rigid-aligned RMS, median of {lu["n_pairs"]} pairs', f'刚性对齐 RMS，{lu["n_pairs"]} 对的中位数'],
   "value": f'{lu["rms_mm_median"]:.2f} mm', "src": "results/deformation/fem_traj_traj_m3.json loading_vs_unloading", "exp": "E18"},
]
FA = json.load(open(ROOT / "web/public/demo-data/clips/uci_full_active.json"))
fullJ = {"run": FA["run"], "time_s": [round(x - FA["time"][0], 3) for x in FA["time"]], "min_detF": FA["scalars"]["min_detF"],
         "frame_step": FA.get("frame_step", 1),
         "sampling": "exported clip frames: every %d-th recorded output frame (%.2f s); the solver's per-integration-step minimum is logged separately" % (FA.get("frame_step", 1), 0.02 * FA.get("frame_step", 1))}
gate = A["gate"]
for arm in gate.values(): arm["volume_change_absmax_pct"] = round(100 * arm["volume_change_absmax"], 3)
numbers = {"peak_median": A["rms_mm_median"], "dt": C["timestep_2ms_vs_1ms_uci_cycle"]["surface_rms_mm_max"], "mesh": C["mesh_h6_vs_h4_st_k25_a0.9"]["surface_rms_mm_max"],
           "csa0": s0["csa_cm2"], "csa9": s9["csa_cm2"], "th0": s0["thickness_mm"], "th9": s9["thickness_mm"], "knee": cmp["M3_st_k25_a0.4:M3_st_k70_a0.4"]}
# E25 promotion gate (element quality + contact, frame 42 and both full trajectories), from the FEM investigation
PG = json.load(open(ROOT / "results/fem_diag/promotion_gate.json"))
promotion = {"rule": PG["rule"], "frame": PG["representative_frame_by_rule"]["frame"], "admissible": PG["frame42"]["admissible"],
             "n_admissible_frames": PG["n_admissible_frames"], "n_frames": PG["active"]["integrator_worst"]["frames"],
             "inadmissible_frames": PG["inadmissible_frames"], "src": "results/fem_diag/promotion_gate.json", "exp": "E25",
             "frame42": {arm: {k: PG["frame42"][arm][k] for k in ("J_min", "J_min_elem", "n_inverted", "tendon_F_N", "contact_VI_N")}
                         | {"penetration_VI_mm": PG["frame42"][arm]["penetration_mm"]["VI"], "penetration_femur_mm": PG["frame42"][arm]["penetration_mm"]["femur"]}
                         for arm in ("active", "passive")},
             "trajectory": {arm: {"J_min": v["J_min"], "J_min_frame": v["J_min_frame"], "inverted_max": v["inverted_max"],
                                  "penetration_VI_max_mm": v["penetration_max_mm"]["VI"], "tendon_F_N_range": v["tendon_F_N_range"]}
                            for arm, v in PG["whole_trajectory"].items()}}
# E30 boundary-model investigation (distributed distal attachment, deformable VI): re-run control and DA pair, same gate rule
BR = json.load(open(ROOT / "results/fem_boundary/boundary_results.json")); BP = BR["pairs"]; BS = BR["single"]
boundary = {"exp": "E30", "src": "results/fem_boundary/boundary_results.json",
            "rerun": {"frame42_penetration_VI_mm": BP["C"]["frame42"]["active"]["penetration_mm"]["VI"], "frame42_admissible": BP["C"]["frame42"]["admissible"],
                      "n_admissible_frames": BP["C"]["n_admissible_frames"], "paired_frame42_mm": BP["C"]["frame42"]["paired_rms_mm"]},
            "distributed": {"paired_frame42_mm": BP["DA"]["frame42"]["paired_rms_mm"], "n_admissible_frames": BP["DA"]["n_admissible_frames"],
                            "n_frames": len(BP["DA"]["paired_rms_mm"]), "full_worst_J": BS["DA_full"]["integrator_worst"]["worst_min_detF"]},
            "m3_full_worst_J": BR["references_M3"]["M3_full_integrator_worst"]["J"],
            "deformable_vi": "no dynamic run solvable (pre-registered spec and one revision); static 25 deg only"}
out = {"numbers": numbers, "fullJ": fullJ, "gate": A["gate"], "promotion": promotion, "boundary": boundary, "peak": A["peak"], "what": "one-factor comparisons on the deployed model variant M3 (one subject); effects vs numerical sensitivities", "variant": A["variant"], "rows": rows}
(ROOT / "web/public/demo-data/evidence.json").write_text(json.dumps(out, ensure_ascii=False, indent=1)); print(json.dumps([[r["id"], r["value"]] for r in rows], ensure_ascii=False))
