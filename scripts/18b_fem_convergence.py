"""E20 convergence checks of the main model M3: time step (2 ms vs 1 ms, UCI cycle) and interior mesh (hmax 6 mm vs 4 mm, same
surface) at the strongest static load (knee 25 deg, a = 0.9). Surface vertex ordering is identical across meshes (surface not remeshed)."""
import json, os
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"])
R = W / "fem/vl_traj"


def surf(run_dir, tag, mesh_dir):
    n = len(np.loadtxt(mesh_dir / "nodes.txt")); s2f = np.loadtxt(mesh_dir / "surface_to_fem.txt").astype(int).ravel()
    X = np.fromfile(run_dir / f"{tag}_nodes.f32", np.float32).reshape(-1, n, 3).astype(float)
    csv = np.atleast_1d(np.genfromtxt(run_dir / f"{tag}_frames.csv", delimiter=",", names=True))
    return X[:, s2f], csv


def cmp(A, ca, B, cb):
    k = min(len(A), len(B)); d = np.linalg.norm(A[:k] - B[:k], axis=2) * 1e3
    rms = np.sqrt((d ** 2).mean(1)); fa, fb = np.array(ca["tendon_F_N"][:k]), np.array(cb["tendon_F_N"][:k])
    return {"frames": int(k), "surface_rms_mm_max": float(rms.max()), "surface_rms_mm_mean": float(rms.mean()), "surface_max_mm": float(d.max()),
            "tendon_F_rel_diff_max": float(np.max(np.abs(fa - fb) / np.maximum(np.abs(fb), 1))), "tendon_F_N_last": [float(fa[-1]), float(fb[-1])],
            "min_detF_last": [float(ca["min_detF"][k - 1]), float(cb["min_detF"][k - 1])]}


out = {}
A, ca = surf(R / "traj_m3", "M3_uci_cycle", W / "fem/vl"); B, cb = surf(R / "conv_m3", "M3_uci_cycle_dt1ms", W / "fem/vl")
out["timestep_2ms_vs_1ms_uci_cycle"] = cmp(A, ca, B, cb)
A, ca = surf(R / "traj_m3", "M3_st_k25_a0.9", W / "fem/vl"); B, cb = surf(R / "conv_m3", "M3h4_st_k25_a0.9", W / "fem/vl_h4")
out["mesh_h6_vs_h4_st_k25_a0.9"] = {**cmp(A, ca, B, cb), "n_tets": [int(len(np.loadtxt(W / "fem/vl/elems.txt"))), int(len(np.loadtxt(W / "fem/vl_h4/elems.txt")))]}
json.dump(out, open(ROOT / "results/deformation/fem_convergence_m3.json", "w"), indent=1); print(json.dumps(out, indent=1))
