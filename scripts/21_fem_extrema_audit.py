"""E26 — Sampling audit of reported FEM extrema (E17-E20 runs).

Every quantity is reported at the resolution it was actually computed at:
  integrator   : every solver step (2 ms or 1 ms) — only the per-step minimum element det F is logged there
                 (<tag>_log.txt: COMPLETED worstMinJ / lowJ lines, threshold 0.15);
  frames       : every recorded output frame (frameDt; <tag>_frames.csv) — tendon force, volume, min det F, contact forces;
  sampled      : every `step`-th recorded frame (scripts/18 default step=5) — expensive geometry analysis (sections,
                 penetration, slip, nodal J), as stored in results/deformation/fem_traj_<matrix>.json;
  clip         : frames exported to the web clip (configs/clips.json frame_step).
Cheap extrema are recomputed over ALL recorded frames. Output: results/fem_diag/extrema_audit.json
"""
import json, os, re
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"])


def run(matrix, tag, step=5):
    d = W / "fem/vl_traj" / matrix
    csv = np.atleast_1d(np.genfromtxt(d / f"{tag}_frames.csv", delimiter=",", names=True))
    log = (d / f"{tag}_log.txt").read_text()
    m = re.search(r"COMPLETED t=([\d.]+) frames=(\d+) worstMinJ=([\d.eE+-]+) elem=(\d+) at t=([\d.]+)", log)
    hdr = re.search(r"dt ([\d.]+)", log)
    low = [l for l in log.splitlines() if l.startswith("lowJ")]
    F = csv["tendon_F_N"]; n = len(F); fdt = float(np.median(np.diff(csv["t_traj_s"]))) if n > 1 else None
    out = {"matrix": matrix, "tag": tag, "status": "COMPLETED" if m else "FAILED", "integrator_dt_s": float(hdr.group(1)) if hdr else None,
           "recorded_frames": int(n), "frame_dt_s": fdt, "t_traj_window_s": [float(csv["t_traj_s"][0]), float(csv["t_traj_s"][-1])],
           "frames": {"tendon_F_N_min": float(F.min()), "tendon_F_N_max": float(F.max()),
                      "tendon_F_N_argmin_t": float(csv["t_traj_s"][F.argmin()]), "tendon_F_N_argmax_t": float(csv["t_traj_s"][F.argmax()]),
                      "volume_rel_absmax": float(np.abs(csv["volume_rel"]).max()), "min_detF": float(csv["min_detF"].min()),
                      "min_detF_elem": int(csv["elem_min_detF"][csv["min_detF"].argmin()]), "min_detF_t": float(csv["t_traj_s"][csv["min_detF"].argmin()]),
                      "contact_obst_N_max": float(np.sqrt(csv["contact_obst_Fx"] ** 2 + csv["contact_obst_Fy"] ** 2 + csv["contact_obst_Fz"] ** 2).max()),
                      "contact_femur_N_max": float(np.sqrt(csv["contact_femur_Fx"] ** 2 + csv["contact_femur_Fy"] ** 2 + csv["contact_femur_Fz"] ** 2).max())},
           f"sampled_step{step}": {"n": int(len(F[::step])), "tendon_F_N_min": float(F[::step].min()), "tendon_F_N_max": float(F[::step].max()),
                                   "min_detF": float(csv["min_detF"][::step].min())}}
    if m:
        out["integrator"] = {"worst_min_detF": float(m.group(3)), "elem": int(m.group(4)), "t_sim_s": float(m.group(5)),
                             "n_steps_below_0.15": len(low)}
    elif low:
        out["integrator"] = {"n_steps_below_0.15": len(low), "last_lowJ": low[-1]}
    return out


if __name__ == "__main__":
    runs = [("traj_m3", t) for t in ("M3_uci_cycle", "M3_uci_cycle_passive", "M3_uci_full", "M3_uci_full_passive", "M3_st_k25_a0.0",
                                     "M3_st_k25_a0.4", "M3_st_k25_a0.9", "M3_st_k70_a0.0", "M3_st_k70_a0.4")] + [("traj_m3_retry", "M3_opencap_passive_dt1ms")]
    res = {"definition": __doc__.strip(), "runs": [run(mx, t) for mx, t in runs]}
    clips = json.load(open(ROOT / "configs/clips.json"))["clips"]
    res["clips"] = []
    for c in clips:
        j = json.load(open(ROOT / "web/public/demo-data/clips" / f"{c['id']}.json")); f = np.array(j["scalars"]["tendon_F_N"])
        res["clips"].append({"id": c["id"], "run": j["run"], "frame_step": j.get("frame_step", 1), "n_frames": len(f),
                             "tendon_F_N_min": float(f.min()), "tendon_F_N_max": float(f.max())})
    s = json.load(open(ROOT / "results/deformation/fem_traj_traj_m3.json"))
    res["published_E17_summary_ranges"] = {t: r.get("tendon_F_N_range") for t, r in s["runs"].items()}
    res["finding"] = ("E17 'tendon force 135-641 N' (M3_uci_cycle) is the range over every 5th recorded frame (scripts/18 --step 5, 22 of 110 "
                      "frames at 0.1 s spacing); over all 110 recorded frames (0.02 s, as in the web clip) the same run spans 101.4-640.7 N. "
                      "Same run, same window; the difference is sampling only. Tendon force is not logged at integrator resolution.")
    out = ROOT / "results/fem_diag/extrema_audit.json"; out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res, indent=1).replace(str(W), "$MIMDT_WORK"))
    for r in res["runs"]:
        print(r["tag"], r["recorded_frames"], r["frame_dt_s"], "F all %.1f-%.1f" % (r["frames"]["tendon_F_N_min"], r["frames"]["tendon_F_N_max"]),
              "F s5 %.1f-%.1f" % (r["sampled_step5"]["tendon_F_N_min"], r["sampled_step5"]["tendon_F_N_max"]),
              "J frames %.4f (e%d t%.2f)" % (r["frames"]["min_detF"], r["frames"]["min_detF_elem"], r["frames"]["min_detF_t"]), "J int", r.get("integrator"),
              "Cobst %.0f" % r["frames"]["contact_obst_N_max"])
    for c in res["clips"]: print(c)
