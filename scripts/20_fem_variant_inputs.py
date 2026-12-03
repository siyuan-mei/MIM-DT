"""E23/E24 — Variant input directories for the one-change-at-a-time FEM failure experiments (written to $MIMDT_WORK/fem/diag_v4/inputs).

  mesh-<name>   : local mesh improvement. Interior (non-surface) nodes within `rings` node-rings of the seed nodes are relocated by
                  constrained quality optimisation (maximise the minimum mean-ratio quality 12(3|V|)^(2/3)/sum(l^2) of the incident
                  tets, all incident volumes kept positive). Connectivity, surface nodes, attachment node sets are unchanged (the
                  surface correspondence surface_to_fem is verified exact); the fibre prior is recomputed with the SAME Laplace
                  construction (scripts/08b) on the new node positions.
  distwide      : load transfer. The distal attachment patch (nodes tied to the aponeurosis plate) is grown to all surface nodes
                  within `grow_mm` of the original patch; mesh and fibres unchanged.
Also reports per-mesh "near-surface cap" statistics: tets with exactly three surface nodes, height of the interior node above
the surface face (a cap of height h inverts when that node moves h towards the face).
Usage: python scripts/20_fem_variant_inputs.py
"""
import json, os, shutil
from pathlib import Path
import numpy as np
import scipy.sparse as sp, scipy.sparse.linalg as spla
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"]); OUT = W / "fem/diag_v4/inputs"
FILES = ["nodes.txt", "elems.txt", "fibres.txt", "prox_nodes.txt", "dist_nodes.txt", "surface_to_fem.txt", "patella_motion.txt",
         "femur_ground.obj", "vi_ground.obj", "prox_strip_nodes.txt"]


def laplace_fibres(V, T, prox, dist):            # identical to scripts/08b_vl_volume_mesh.py
    n = len(V); a, b, c, d = (V[T[:, i]] for i in range(4))
    J = np.stack([b - a, c - a, d - a], axis=2); vol = np.abs(np.linalg.det(J)) / 6; Jinv = np.linalg.inv(J)
    Gref = np.array([[-1, -1, -1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], float); G = np.einsum("kj,mji->mki", Gref, Jinv)
    Ke = np.einsum("mki,mli->mkl", G, G) * vol[:, None, None]
    K = sp.csr_matrix((Ke.ravel(), (np.repeat(T, 4, axis=1).ravel(), np.tile(T, (1, 4)).ravel())), shape=(n, n))
    u = np.zeros(n); fixed = np.zeros(n, bool); fixed[prox] = True; fixed[dist] = True; u[dist] = 1.0; free = ~fixed
    u[free] = spla.spsolve(K[free][:, free].tocsc(), -K[free][:, fixed] @ u[fixed])
    grad = np.einsum("mki,mk->mi", G, u[T]); return grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-12)


def vol_q(P):                                   # P (m,4,3) -> signed volume, mean-ratio quality
    v = np.einsum("ij,ij->i", P[:, 1] - P[:, 0], np.cross(P[:, 2] - P[:, 0], P[:, 3] - P[:, 0])) / 6
    l2 = sum(((P[:, i] - P[:, j]) ** 2).sum(1) for i, j in ((0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)))
    return v, 12 * np.cbrt(3 * np.abs(v)) ** 2 / l2


def load(d):
    D = W / "fem" / d
    return (np.loadtxt(D / "nodes.txt"), np.loadtxt(D / "elems.txt").astype(int), np.loadtxt(D / "prox_nodes.txt").astype(int).ravel(),
            np.loadtxt(D / "dist_nodes.txt").astype(int).ravel(), np.loadtxt(D / "surface_to_fem.txt").astype(int).ravel())


def cap_stats(V, T, s2f):
    surf = np.zeros(len(V), bool); surf[s2f] = True; ns = surf[T].sum(1); caps = np.where(ns == 3)[0]; h = []
    for e in caps:
        t = T[e]; i = t[~surf[t]][0]; f = t[surf[t]]
        n = np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]); n /= np.linalg.norm(n); h.append(abs((V[i] - V[f[0]]) @ n))
    h = np.array(h) * 1e3
    return {"n_caps_3_surface_nodes": int(len(caps)), "cap_height_mm_min": float(h.min()), "cap_height_mm_p05": float(np.percentile(h, 5)),
            "n_caps_h_lt_1mm": int((h < 1).sum()), "n_caps_h_lt_0.5mm": int((h < 0.5).sum())}, dict(zip(caps.tolist(), h.tolist()))


def improve(V, T, s2f, seeds, rings=2, sweeps=6):
    surf = np.zeros(len(V), bool); surf[s2f] = True
    adj = [set() for _ in range(len(V))]; inc = [[] for _ in range(len(V))]
    for e, t in enumerate(T):
        for a in t: inc[a].append(e); adj[a].update(t)
    sel = set(seeds)
    for _ in range(rings): sel |= set().union(*[adj[s] for s in sel])
    sel = sorted(s for s in sel if not surf[s]); V = V.copy(); log = []
    for sw in range(sweeps):
        for nidx in sel:
            E = np.array(inc[nidx]); x0 = V[nidx].copy()
            def f(x):
                V[nidx] = x; v, q = vol_q(V[T[E]]); V[nidx] = x0
                return 1e3 if (v <= 0).any() else -q.min()
            r = minimize(f, x0, method="Nelder-Mead", options={"xatol": 1e-6, "fatol": 1e-5, "maxiter": 400, "initial_simplex": x0 + np.vstack([np.zeros(3), np.eye(3) * 5e-4])})
            if r.fun < f(x0): V[nidx] = r.x
        log.append(float(vol_q(V[T[np.unique(np.concatenate([inc[s] for s in sel]))]])[1].min()))
    return V, sel, log


def write_variant(name, src, V=None, dist=None, fib=None, meta=None):
    D = OUT / name; D.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        s = W / "fem" / src / f
        if not s.exists(): s = W / "fem/vl" / f              # shared obstacle / kinematics files
        if s.exists(): shutil.copy(s, D / f)
    if V is not None: np.savetxt(D / "nodes.txt", V, fmt="%.9f")
    if dist is not None: np.savetxt(D / "dist_nodes.txt", dist, fmt="%d")
    if fib is not None: np.savetxt(D / "fibres.txt", fib, fmt="%.7f")
    json.dump(meta, open(D / "variant.json", "w"), indent=1)


if __name__ == "__main__":
    rep = {"caps": {}, "variants": {}}
    for m in ("vl_h10", "vl", "vl_h4"):
        V, T, prox, dist, s2f = load(m); rep["caps"][m], hc = cap_stats(V, T, s2f)
        if m == "vl": rep["caps"][m]["elem_3447_cap_height_mm"] = hc.get(3447)
    # (a) local mesh improvement around the failing element / nodes
    for name, src, seeds in (("mesh_s2539", "vl", [2539]), ("mesh_h10_s1697_1779", "vl_h10", [1697, 1779]), ("mesh_s8740", "vl", [465, 2513, 464, 376])):
        V, T, prox, dist, s2f = load(src); _, q0 = vol_q(V[T]); Vn, sel, lg = improve(V, T, s2f, seeds)
        v1, q1 = vol_q(Vn[T]); moved = np.linalg.norm(Vn - V, axis=1) * 1e3
        assert np.abs(Vn[s2f] - V[s2f]).max() == 0 and (v1 > 0).all()
        fib = laplace_fibres(Vn, T, prox, dist); fib0 = np.loadtxt(W / "fem" / src / "fibres.txt")
        _, hc1 = cap_stats(Vn, T, s2f)
        meta = {"change": "local mesh improvement (interior nodes only)", "source_mesh": src, "seed_nodes": seeds, "relocated_nodes": len(sel),
                "max_node_move_mm": float(moved.max()), "surface_nodes_moved_mm": 0.0, "connectivity_changed": False,
                "min_quality_region_before": float(q0[np.isin(T, sel).any(1)].min()), "min_quality_region_after": lg[-1], "sweeps": lg,
                "fibre_prior": "recomputed (Laplace, same construction)", "fibre_change_deg_max": float(np.degrees(np.arccos(np.clip(np.abs((fib * fib0).sum(1)), 0, 1))).max())}
        if name == "mesh_s8740": meta["elem_8740"] = {"quality_before": float(q0[8740]), "quality_after": float(q1[8740])}
        if name == "mesh_s2539": meta["elem_3447"] = {"cap_height_mm_before": cap_stats(V, T, s2f)[1].get(3447), "cap_height_mm_after": hc1.get(3447),
                                            "quality_before": float(q0[3447]), "quality_after": float(q1[3447])}
        write_variant(name, src, V=Vn, fib=fib, meta=meta); rep["variants"][name] = meta
    # (b) load transfer: widened distal attachment
    V, T, prox, dist, s2f = load("vl"); grow = 10.0
    sv = s2f; dmin = np.min(np.linalg.norm(V[sv][:, None] - V[dist][None], axis=2), 1) * 1e3
    nd = np.setdiff1d(np.union1d(dist, sv[dmin <= grow]), prox)
    meta = {"change": "distal attachment patch grown to surface nodes within %.0f mm of the original patch (load transfer via a wider aponeurosis proxy)" % grow,
            "source_mesh": "vl", "dist_nodes_before": int(len(dist)), "dist_nodes_after": int(len(nd)), "fibre_prior": "unchanged (one change at a time)"}
    write_variant("distwide", "vl", dist=nd, meta=meta); rep["variants"]["distwide"] = meta
    # unloaded control trajectory: knee 0 deg, a = 0 (rows t knee a)
    (OUT / "traj").mkdir(parents=True, exist_ok=True); np.savetxt(OUT / "traj/rest_k0_a0.txt", [[0, 0, 0], [1.0, 0, 0]], fmt="%.4f")
    out = ROOT / "results/fem_diag/variant_inputs.json"; out.write_text(json.dumps(rep, indent=1).replace(str(W), "$MIMDT_WORK"))
    print(json.dumps(rep, indent=1))
