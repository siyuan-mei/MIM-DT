"""V5 numerical sentinel for a UI-only release: recompute the paired result from the SHIPPED clips and compare with the stored
derived results, and check that the clip files are byte-identical to the audited release commit.

- decodes uci_cycle_active / uci_cycle_passive (script 22 decoder: each clip's own int16 scale + common 1,502-vertex rest mesh);
- asserts identical time, knee and bone-transform arrays; recomputes the per-frame all-vertex RMS after proper rigid alignment
  (Kabsch, det +1, no scale) and its peak/frame; compares with results/deformation/paired_anchor.json and the E25 gate count;
- sha256 of every clip file now vs `git show <commit>:<path>`.
Usage: python scripts/31_clip_sentinel.py [commit]  → results/metrics/clip_sentinel.json
"""
import hashlib, importlib.util, json, subprocess, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; D = ROOT / "web/public/demo-data"
spec = importlib.util.spec_from_file_location("pa", ROOT / "scripts/22_paired_anchor.py"); PA = importlib.util.module_from_spec(spec); spec.loader.exec_module(PA)
COMMIT = sys.argv[1] if len(sys.argv) > 1 else "5a1505debcc9ff82ad21b722ea878161f3f8b2ed"

surf = json.load(open(D / "deformation/vl_surface.json")); V0 = np.array(surf["V0_femur_frame"], float)
ca, A = PA.decode("uci_cycle_active", V0); cp, P = PA.decode("uci_cycle_passive", V0)
same = {"time": ca["time"] == cp["time"], "knee_deg": ca["knee_deg"] == cp["knee_deg"], "bones": ca["bones"] == cp["bones"]}
rms = np.array([PA.kabsch_rms(A[i], P[i])[0] * 1e3 for i in range(len(A))]); k = int(rms.argmax())
anchor = json.load(open(ROOT / "results/deformation/paired_anchor.json")); gate = json.load(open(ROOT / "results/fem_diag/promotion_gate.json"))
files = sorted({f"clips/{c}.json" for c in ("uci_cycle_active", "uci_cycle_passive")} | {ca["vl"]["bin"], cp["vl"]["bin"]} | {"deformation/vl_surface.json", "clips/index.json"})
def blob(path):
    try: return hashlib.sha256(subprocess.run(["git", "show", f"{COMMIT}:web/public/demo-data/{path}"], cwd=ROOT, capture_output=True, check=True).stdout).hexdigest()
    except subprocess.CalledProcessError: return None
sha = {f: {"now": hashlib.sha256((D / f).read_bytes()).hexdigest(), "release": blob(f)} for f in files}
out = {"commit": COMMIT, "n_frames": len(A), "n_vertices": int(A.shape[1]), "identical_arrays": same,
       "peak_rms_mm": float(rms[k]), "peak_frame": k, "peak_time_s": ca["time"][k], "stored_peak_rms_mm": anchor["peak"]["rms_mm"], "stored_peak_frame": anchor["peak"]["frame"],
       "peak_matches_stored": bool(abs(rms[k] - anchor["peak"]["rms_mm"]) < 5e-4 and k == anchor["peak"]["frame"]),
       "gate_admissible_frames": gate["n_admissible_frames"], "clip_files_identical_to_release": all(v["now"] == v["release"] for v in sha.values()), "sha256": sha}
(ROOT / "results/metrics/clip_sentinel.json").write_text(json.dumps(out, indent=1))
print(json.dumps({k: v for k, v in out.items() if k != "sha256"}, indent=1))
assert all(same.values()) and out["peak_matches_stored"] and out["clip_files_identical_to_release"], "sentinel failed"
