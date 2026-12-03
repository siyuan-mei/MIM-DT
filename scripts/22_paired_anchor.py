"""Independently reproducible anchor for the homepage claim: paired activation-on/off VL shape difference.

Decodes the paired web clips (uci_cycle_active / uci_cycle_passive) with each clip's OWN scale and the common rest mesh
(vl_surface.json V0_femur_frame), checks identical time/knee arrays and vertex correspondence (same mesh, same vertex IDs),
then per frame aligns passive->active with least-squares translation + proper rotation (Kabsch, det +1, no scale) and
reports the all-vertex RMS. Also reports the native femur-frame (unaligned) per-vertex difference at the peak frame.
Output: results/deformation/paired_anchor.json (single derived result linked from prose, figures and captions)."""
import json, hashlib, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; D = ROOT / "web/public/demo-data"

def decode(cid, V0):
    c = json.load(open(D / f"clips/{cid}.json")); n = c["vl"]["n_frames"]
    q = np.fromfile(D / c["vl"]["bin"], np.int16).reshape(n, len(V0), 3)
    return c, V0[None] + q.astype(float) * c["vl"]["scale_m"]

def kabsch_rms(P, Q):
    """RMS of Q after best proper rigid alignment onto P (both Nx3)."""
    pc, qc = P.mean(0), Q.mean(0); H = (Q - qc).T @ (P - pc); U, S, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T)); R = Vt.T @ np.diag([1, 1, d]) @ U.T
    Qa = (Q - qc) @ R.T + pc
    return float(np.sqrt(((Qa - P) ** 2).sum(1).mean())), R, Qa

def main():
    surf = json.load(open(D / "deformation/vl_surface.json")); V0 = np.array(surf["V0_femur_frame"], float)
    ca, A = decode("uci_cycle_active", V0); cp, P = decode("uci_cycle_passive", V0)
    assert ca["pair"] == "uci_cycle_passive" and ca["vl"]["bin"] != cp["vl"]["bin"]
    assert ca["time"] == cp["time"] and ca["knee_deg"] == cp["knee_deg"], "pose/time arrays differ"
    assert A.shape == P.shape and A.shape[1] == len(V0)
    rms = []; Rs = []
    for i in range(len(A)):
        r, R, _ = kabsch_rms(A[i], P[i]); rms.append(r); Rs.append(R)
        assert abs(np.linalg.det(R) - 1) < 1e-9
    rms = np.array(rms); k = int(rms.argmax())
    native = np.linalg.norm(A[k] - P[k], axis=1)
    _, _, Pa = kabsch_rms(A[k], P[k]); aligned = np.linalg.norm(A[k] - Pa, axis=1)
    rot_deg = float(np.degrees(np.arccos(np.clip((np.trace(Rs[k]) - 1) / 2, -1, 1))))
    sha = {f: hashlib.sha256(open(D / f, "rb").read()).hexdigest()[:16] for f in
           ["clips/uci_cycle_active.json", "clips/uci_cycle_active_vl.bin", "clips/uci_cycle_passive.json", "clips/uci_cycle_passive_vl.bin", "deformation/vl_surface.json"]}
    out = {
        "what": "per-frame all-vertex RMS between activation-on and activation-off VL surfaces at identical knee trajectory, "
                "after least-squares translation+proper rotation (no scale); max over one representative cycle of one model",
        "not": ["an average over people", "a prediction error", "an in-vivo activation effect", "a peak single-vertex displacement"],
        "clips": ["uci_cycle_active", "uci_cycle_passive"], "run_active": ca["run"], "run_passive": cp["run"], "variant": ca["variant"],
        "n_frames": len(A), "n_vertices": int(A.shape[1]), "knee_identical": True, "time_identical": True,
        "peak": {"rms_mm": round(float(rms[k]) * 1e3, 3), "frame": k, "time_s": round(ca["time"][k] - ca["time"][0], 4),
                 "time_abs_s": ca["time"][k], "knee_deg": round(ca["knee_deg"][k], 2), "activation": round(ca["activation"][k], 4),
                 "alignment_rotation_deg": round(rot_deg, 3),
                 "native_femur_frame_mm": {"max": round(float(native.max()) * 1e3, 2), "p95": round(float(np.percentile(native, 95)) * 1e3, 2), "median": round(float(np.median(native)) * 1e3, 2)},
                 "aligned_per_vertex_mm": {"max": round(float(aligned.max()) * 1e3, 2), "p95": round(float(np.percentile(aligned, 95)) * 1e3, 2)}},
        "rms_mm_per_frame": [round(float(r) * 1e3, 3) for r in rms],
        "rms_mm_median": round(float(np.median(rms)) * 1e3, 3),
        "decode_tolerance_mm": round(max(ca["vl"]["tolerance_m"], cp["vl"]["tolerance_m"]) * 1e3, 5),
        "asset_sha256_16": sha,
        # numerical state of both arms (per recorded output frame, from the clip scalars exported by script 18 from the run CSV)
        "gate": {arm: {"worst_element_J_at_peak": c["scalars"]["min_detF"][k], "worst_element_J_cycle_min": min(c["scalars"]["min_detF"]),
                       "worst_element_J_cycle_argmin_frame": int(np.argmin(c["scalars"]["min_detF"])),
                       "volume_change_at_peak": c["scalars"]["volume_rel"][k], "volume_change_absmax": max(abs(v) for v in c["scalars"]["volume_rel"]),
                       "tendon_force_N_at_peak": c["scalars"]["tendon_F_N"][k], "tendon_force_N_range_all_frames": [min(c["scalars"]["tendon_F_N"]), max(c["scalars"]["tendon_F_N"])]}
                 for arm, c in (("active", ca), ("passive", cp))},
        "reproduce": "python3 scripts/22_paired_anchor.py",
    }
    (ROOT / "results/deformation/paired_anchor.json").write_text(json.dumps(out, indent=1))
    print(json.dumps({k: out[k] for k in ("n_frames", "n_vertices", "peak", "rms_mm_median")}, indent=1))
    if "--check" in sys.argv:
        assert abs(out["peak"]["rms_mm"] - 16.487) < 0.0015 and k == 42, out["peak"]

if __name__ == "__main__":
    main()
