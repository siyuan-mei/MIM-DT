"""E23/E24 — Rest-geometry diagnostics of the VL tetrahedral meshes (h10 / h6 / h4) and of named elements.

Per element: rest volume, radius ratio (3 r_in / r_circ, 1 = regular), minimum dihedral angle, edge aspect,
number of boundary nodes, attachment membership (proximal fixed / distal plate nodes), distance from the centroid to
the nearest proximal / distal attachment node, fibre-direction coherence with face neighbours (mean |f_i . f_j|).
Inputs: $MIMDT_WORK/fem/<dir>/{nodes,elems,fibres,prox_nodes,dist_nodes,surface_to_fem}.txt. Light numpy only.
Usage: python scripts/19_fem_element_diagnostics.py [--watch vl:3447 vl_h10:3068 ...] [--out results/fem_diag/mesh_quality.json]
"""
import argparse, json, os
from pathlib import Path
import numpy as np

W = Path(os.environ["MIMDT_WORK"]); ROOT = Path(__file__).resolve().parents[1]


def load(d):
    D = W / "fem" / d
    V = np.loadtxt(D / "nodes.txt"); T = np.loadtxt(D / "elems.txt").astype(int); F = np.loadtxt(D / "fibres.txt")
    prox = np.loadtxt(D / "prox_nodes.txt").astype(int).ravel(); dist = np.loadtxt(D / "dist_nodes.txt").astype(int).ravel()
    s2f = np.loadtxt(D / "surface_to_fem.txt").astype(int).ravel()
    return V, T, F, prox, dist, s2f


def tet_quality(V, T):
    P = V[T]                                   # (n,4,3)
    a, b, c, d = P[:, 0], P[:, 1], P[:, 2], P[:, 3]
    vol = np.einsum("ij,ij->i", b - a, np.cross(c - a, d - a)) / 6.0
    faces = [(1, 2, 3), (0, 2, 3), (0, 1, 3), (0, 1, 2)]
    areas = np.stack([0.5 * np.linalg.norm(np.cross(P[:, j] - P[:, i], P[:, k] - P[:, i]), axis=1) for i, j, k in faces], 1)
    r_in = 3 * np.abs(vol) / areas.sum(1)
    # circumradius
    A = np.stack([b - a, c - a, d - a], 1); rhs = 0.5 * np.stack([(b - a) ** 2, (c - a) ** 2, (d - a) ** 2], 1).sum(2)
    with np.errstate(all="ignore"):
        cc = np.linalg.solve(A, rhs[..., None])[..., 0]
    r_c = np.linalg.norm(cc, axis=1)
    rr = 3 * r_in / r_c
    edges = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)]
    L = np.stack([np.linalg.norm(P[:, i] - P[:, j], axis=1) for i, j in edges], 1)
    # dihedral angles: for edge (i,j) the angle between faces containing it = pi - angle between outward normals
    n = []
    for (i, j, k), opp in zip(faces, range(4)):
        nn = np.cross(P[:, j] - P[:, i], P[:, k] - P[:, i]); nn /= np.linalg.norm(nn, axis=1, keepdims=True)
        s = np.sign(np.einsum("ij,ij->i", nn, P[:, opp] - P[:, i])); n.append(-nn * s[:, None])   # outward
    dih = []
    for f1 in range(4):
        for f2 in range(f1 + 1, 4):
            dih.append(np.degrees(np.pi - np.arccos(np.clip(np.einsum("ij,ij->i", n[f1], n[f2]), -1, 1))))
    dih = np.stack(dih, 1)
    return dict(vol=vol, rr=rr, min_dih=dih.min(1), max_dih=dih.max(1), aspect=L.max(1) / L.min(1), Lmin=L.min(1), Lmax=L.max(1))


def face_neighbours(T):
    from collections import defaultdict
    fm = defaultdict(list)
    for e, t in enumerate(T):
        for f in ((t[1], t[2], t[3]), (t[0], t[2], t[3]), (t[0], t[1], t[3]), (t[0], t[1], t[2])):
            fm[tuple(sorted(f))].append(e)
    nb = [[] for _ in range(len(T))]
    for es in fm.values():
        if len(es) == 2: nb[es[0]].append(es[1]); nb[es[1]].append(es[0])
    return nb


def summarize(d, watch):
    V, T, F, prox, dist, s2f = load(d); q = tet_quality(V, T); nb = face_neighbours(T)
    surf = np.zeros(len(V), bool); surf[s2f] = True
    isP = np.zeros(len(V), bool); isP[prox] = True; isD = np.zeros(len(V), bool); isD[dist] = True
    C = V[T].mean(1)
    dP = np.min(np.linalg.norm(C[:, None] - V[prox][None], axis=2), 1); dD = np.min(np.linalg.norm(C[:, None] - V[dist][None], axis=2), 1)
    coh = np.array([np.mean(np.abs(F[nb[e]] @ F[e])) if nb[e] else np.nan for e in range(len(T))])
    out = {"dir": d, "n_nodes": int(len(V)), "n_elems": int(len(T)), "n_surface_nodes": int(surf.sum()),
           "rest_volume_ml": float(np.abs(q["vol"]).sum() * 1e6),
           "radius_ratio": {"min": float(q["rr"].min()), "p01": float(np.percentile(q["rr"], 1)), "median": float(np.median(q["rr"])),
                            "n_below_0.2": int((q["rr"] < 0.2).sum()), "n_below_0.1": int((q["rr"] < 0.1).sum())},
           "min_dihedral_deg": {"min": float(q["min_dih"].min()), "p01": float(np.percentile(q["min_dih"], 1)), "n_below_5": int((q["min_dih"] < 5).sum())},
           "edge_mm": {"median": float(np.median(q["Lmax"]) * 1e3)},
           "elements_with_all_nodes_on_surface": int(surf[T].all(1).sum()),
           "fibre_coherence_median": float(np.nanmedian(coh)), "watch": {}}
    for e in watch:
        t = T[e]
        out["watch"][str(e)] = {
            "nodes": t.tolist(), "rest_volume_mm3": float(q["vol"][e] * 1e9), "radius_ratio": float(q["rr"][e]),
            "radius_ratio_percentile": float((q["rr"] < q["rr"][e]).mean() * 100),
            "min_dihedral_deg": float(q["min_dih"][e]), "max_dihedral_deg": float(q["max_dih"][e]), "edge_aspect": float(q["aspect"][e]),
            "edge_min_max_mm": [float(q["Lmin"][e] * 1e3), float(q["Lmax"][e] * 1e3)],
            "n_surface_nodes": int(surf[t].sum()), "n_prox_nodes": int(isP[t].sum()), "n_dist_nodes": int(isD[t].sum()),
            "centroid_dist_to_prox_mm": float(dP[e] * 1e3), "centroid_dist_to_dist_mm": float(dD[e] * 1e3),
            "fibre": F[e].tolist(), "fibre_coherence_face_neighbours": float(coh[e]),
            "neighbours": [{"elem": int(n), "radius_ratio": float(q["rr"][n]), "n_dist_nodes": int(isD[T[n]].sum()),
                            "fibre_dot": float(F[n] @ F[e])} for n in nb[e]],
        }
    return out, q, dD


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--watch", nargs="*", default=["vl:3447"])
    ap.add_argument("--out", default=str(ROOT / "results/fem_diag/mesh_quality.json")); a = ap.parse_args()
    w = {}
    for s in a.watch:
        d, e = s.split(":"); w.setdefault(d, []).append(int(e))
    res = {}
    for d in ("vl_h10", "vl", "vl_h4"):
        res[d] = summarize(d, w.get(d, []))[0]
    res["note"] = "vl = h6 (V1 main mesh). Element indices are 0-based rows of elems.txt (= ArtiSynth element numbers)."
    Path(a.out).parent.mkdir(parents=True, exist_ok=True); json.dump(res, open(a.out, "w"), indent=1)
    print(json.dumps({d: {k: v for k, v in r.items() if k != "watch"} for d, r in res.items() if isinstance(r, dict)}, indent=1))
    for d, r in res.items():
        if isinstance(r, dict):
            for e, x in r["watch"].items(): print(d, e, json.dumps({k: v for k, v in x.items() if k != "neighbours"})); [print("   nb", n) for n in x["neighbours"]]
