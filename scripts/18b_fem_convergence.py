"""E20 convergence checks of the main model M3: time step (2 ms vs 1 ms, UCI cycle) and interior mesh (hmax 6 mm vs 4 mm, same
surface) at the strongest static load (knee 25 deg, a = 0.9). Surface vertex ordering is identical across meshes (surface not remeshed).
E26: runs are read with the strict reader (src/mimdt/fem_runs.py); a comparison is REJECTED (not prefix-trimmed) unless both runs have the
same rest-surface correspondence (identical surface vertex coordinates), the same number of frames, trajectory time, knee angle and
activation."""
import json, os, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"])
sys.path.insert(0, str(ROOT / "src"))
from mimdt.fem_runs import read_completed_run  # noqa: E402
R = W / "fem/vl_traj"


class Incompatible(ValueError):
    pass


def surf(run_dir, tag, mesh_dir):
    V0 = np.loadtxt(mesh_dir / "nodes.txt"); s2f = np.loadtxt(mesh_dir / "surface_to_fem.txt").astype(int).ravel()
    r = read_completed_run(run_dir, tag, len(V0), mesh_dir=mesh_dir)
    return r.nodes[:, s2f], r.csv, V0[s2f]


def check_compatible(ca, cb, restA, restB):
    if restA.shape != restB.shape or np.abs(restA - restB).max() > 1e-9: raise Incompatible("rest-surface correspondence differs")
    if len(ca) != len(cb): raise Incompatible(f"frame counts differ ({len(ca)} vs {len(cb)})")
    for c, tol in (("t_traj_s", 1e-6), ("knee_deg", 1e-3), ("activation", 1e-4)):
        if not np.allclose(ca[c], cb[c], atol=tol): raise Incompatible(f"{c} differs")


def cmp(A, ca, rA, B, cb, rB):
    check_compatible(ca, cb, rA, rB)
    d = np.linalg.norm(A - B, axis=2) * 1e3
    rms = np.sqrt((d ** 2).mean(1)); fa, fb = np.array(ca["tendon_F_N"]), np.array(cb["tendon_F_N"])
    return {"frames": int(len(A)), "surface_rms_mm_max": float(rms.max()), "surface_rms_mm_mean": float(rms.mean()), "surface_max_mm": float(d.max()),
            "tendon_F_rel_diff_max": float(np.max(np.abs(fa - fb) / np.maximum(np.abs(fb), 1))), "tendon_F_N_last": [float(fa[-1]), float(fb[-1])],
            "min_detF_last": [float(ca["min_detF"][-1]), float(cb["min_detF"][-1])]}


if __name__ == "__main__":
    out = {}
    A, ca, ra = surf(R / "traj_m3", "M3_uci_cycle", W / "fem/vl"); B, cb, rb = surf(R / "conv_m3", "M3_uci_cycle_dt1ms", W / "fem/vl")
    out["timestep_2ms_vs_1ms_uci_cycle"] = cmp(A, ca, ra, B, cb, rb)
    A, ca, ra = surf(R / "traj_m3", "M3_st_k25_a0.9", W / "fem/vl"); B, cb, rb = surf(R / "conv_m3", "M3h4_st_k25_a0.9", W / "fem/vl_h4")
    out["mesh_h6_vs_h4_st_k25_a0.9"] = {**cmp(A, ca, ra, B, cb, rb), "n_tets": [int(len(np.loadtxt(W / "fem/vl/elems.txt"))), int(len(np.loadtxt(W / "fem/vl_h4/elems.txt")))]}
    dst = Path(os.environ.get("MIMDT_CONV_OUT", ROOT / "results/deformation/fem_convergence_m3.json"))
    json.dump(out, open(dst, "w"), indent=1); print(json.dumps(out, indent=1))
