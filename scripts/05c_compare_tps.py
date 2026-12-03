"""V4: measured effect of the TPS single-fit correction (stage 05) on every warped point.
Compares results/personalization (historical V1-V3), personalization_v4legacy (rerun, legacy refit: reproducibility check)
and personalization_v4single (fix). Output: results/personalization_v4single/tps_singlefit_effect.json"""
import json
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[1]; R = ROOT / "results"
L = lambda d: json.load(open(R / d / "warped_muscle_points.json")); G = lambda d: json.load(open(R / d / "registration.json"))
hist, leg, new = L("personalization"), L("personalization_v4legacy"), L("personalization_v4single")
key = lambda p: (p["muscle"], p["point"])
H = {key(p): np.array(p["lps_tps_mm"]) for p in hist["path_points"]}; Lg = {key(p): np.array(p["lps_tps_mm"]) for p in leg["path_points"]}
N = {key(p): np.array(p["lps_tps_mm"]) for p in new["path_points"]}
assert H.keys() == Lg.keys() == N.keys()
repro = np.array([np.linalg.norm(Lg[k] - H[k]) for k in H]); d = np.array([np.linalg.norm(N[k] - Lg[k]) for k in H])
vl = {f"{k[0]}/{k[1]}": round(float(np.linalg.norm(N[k] - Lg[k])), 3) for k in H if k[0] in ("vaslat_r", "vasmed_r", "vasint_r", "recfem_r")}
wr = [float(np.linalg.norm(np.array(a["lps_tps_mm"]) - np.array(b["lps_tps_mm"]))) for a, b in zip(leg["wrap_objects"], new["wrap_objects"])]
chk = {k: {"legacy_err_mm": G("personalization_v4legacy")["independent_checks"][k].get("err_mm", G("personalization_v4legacy")["independent_checks"][k].get("err_femur_registration_mm")),
           "single_err_mm": G("personalization_v4single")["independent_checks"][k].get("err_mm", G("personalization_v4single")["independent_checks"][k].get("err_femur_registration_mm"))}
       for k in ("hip_joint_centre", "knee_joint_centre", "ankle_joint_centre")}
out = {"what": "distance between path points warped with the legacy refit and with the single validated TPS fit (LPS mm)",
       "reproducibility_vs_historical_mm": {"max": float(repro.max()), "median": float(np.median(repro))},
       "n_path_points": len(H), "path_point_shift_mm": {"median": float(np.median(d)), "p95": float(np.percentile(d, 95)), "max": float(d.max())},
       "quadriceps_points_mm": vl, "wrap_centre_shift_mm": {"max": float(max(wr)) if wr else None}, "joint_checks": chk,
       "propagation": "not propagated to the FEM: the VL FEM attachments are image-derived contact proxies, not these atlas path points; OpenSim moment arms (stage 07) would change by this shift"}
p = R / "personalization_v4single/tps_singlefit_effect.json"; p.write_text(json.dumps(out, indent=1)); print(json.dumps(out, indent=1)[:1500])
