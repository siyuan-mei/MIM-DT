"""E30 — Inputs for the boundary-model investigation: deformable vastus intermedius (VI) and distributed distal VL attachment.

Rules are fixed here BEFORE any E30 run (pre-registration: docs/fem_boundary_investigation.md).

Deformable VI (replaces the rigid obstacle vi_ground.obj by a passive FEM body with the SAME surface):
  - surface: vi_ground.obj exactly (the de-overlapped VI surface used as the rigid obstacle; 0.5 mm clear of the VL rest surface);
    Gmsh tetrahedralises it without remeshing (same settings as the VL, scripts/08b: Delaunay, Netgen optimisation, hmax 6 mm).
  - origin (fixed nodes; VI arises from the anterior/lateral femoral shaft, upper two thirds): VI surface vertices within D_ORIG of the
    femur surface and above 1/3 of the VI height, plus every VI surface vertex initially inside the femur (segmentation overlap;
    these cannot be resolved by contact without an artificial initial impulse). Fallback if fewer than 30 vertices: D_ORIG = 4 mm.
  - distal (insertion into the quadriceps tendon / patella base): VI surface vertices within D_DIST of the quadriceps tendon or
    patella (same rule as the VL distal patch); fallbacks 4 mm, 6 mm if fewer than 10 vertices. Each distal node is tied to the
    kinematic distal target by its own zero-length spring, k_i = k_tendon * A_i / sum(A) (lumped surface area A_i).
  - fibres: Laplace prior u = 0 (origin) / 1 (distal), as for the VL (scripts/08b). Material: as the VL (same Mooney-Rivlin c10,
    kappa, Blemker passive fibre law). Activation 0 unless a run states VI co-activation (sensitivity only).
Distributed VL distal attachment (replaces the rigid aponeurosis plate): the SAME 23 distal nodes, each tied to the kinematic distal
  target by its own zero-length spring, k_i = k_tendon * A_i / sum(A); total translational stiffness equals the plate's 4 x k/4.
Outputs: $MIMDT_WORK/fem/boundary_v5/inputs/{vi/, vl_dist_weights.txt}; report results/fem_boundary/inputs.json.
"""
import json, os
from pathlib import Path
import numpy as np
import trimesh
import gmsh
from scipy.spatial import cKDTree

from mimdt import ROOT
from mimdt import meshing as M

W = Path(os.environ["MIMDT_WORK"]); FV = W / "fem/vl"; OUT = W / "fem/boundary_v5/inputs"; VI = OUT / "vi"
REP = ROOT / "results/fem_boundary"; M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
reg = json.load(open(ROOT / "results/personalization/registration.json"))
O = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
to_g = lambda P: (np.asarray(P) - O) @ M_LPS2G.T / 1000.0
D_ORIG, D_DIST, HMAX = 2.5, 2.5, 6.0


def laplace_fibres(V, T, prox, dist):          # identical construction to scripts/08b_vl_volume_mesh.py
    import scipy.sparse as sp, scipy.sparse.linalg as spla
    n = len(V); a, b, c, d = (V[T[:, i]] for i in range(4))
    J = np.stack([b - a, c - a, d - a], axis=2); vol = np.abs(np.linalg.det(J)) / 6; Jinv = np.linalg.inv(J)
    Gref = np.array([[-1, -1, -1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], float); G = np.einsum("kj,mji->mki", Gref, Jinv)
    Ke = np.einsum("mki,mli->mkl", G, G) * vol[:, None, None]
    K = sp.csr_matrix((Ke.ravel(), (np.repeat(T, 4, axis=1).ravel(), np.tile(T, (1, 4)).ravel())), shape=(n, n))
    u = np.zeros(n); fixed = np.zeros(n, bool); fixed[prox] = True; fixed[dist] = True; u[dist] = 1.0; free = ~fixed
    u[free] = spla.spsolve(K[free][:, free].tocsc(), -K[free][:, fixed] @ u[fixed])
    grad = np.einsum("mki,mk->mi", G, u[T]); return grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-12)


def lumped_area(V, F, idx):
    A = np.zeros(len(V)); fa = 0.5 * np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1)
    for k in range(3): np.add.at(A, F[:, k], fa / 3)
    return A[idx]


def quality(V, T):
    P = V[T]; v = np.einsum("ij,ij->i", P[:, 1] - P[:, 0], np.cross(P[:, 2] - P[:, 0], P[:, 3] - P[:, 0])) / 6
    l2 = sum(((P[:, i] - P[:, j]) ** 2).sum(1) for i, j in ((0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)))
    return v, 12 * np.cbrt(3 * np.abs(v)) ** 2 / l2


def main():
    assert not VI.exists(), f"{VI} exists: inputs are frozen once runs used them"
    VI.mkdir(parents=True); REP.mkdir(parents=True, exist_ok=True)
    vi = trimesh.load(FV / "vi_ground.obj", process=False); Vs, Fs = np.asarray(vi.vertices), np.asarray(vi.faces)
    surf = {"n_vertices": int(len(Vs)), "n_faces": int(len(Fs)), "watertight": bool(vi.is_watertight), "volume_ml": float(abs(vi.volume) * 1e6)}
    # ---- tetrahedralise the fixed surface (units mm for Gmsh, as in 08b) ----
    stl = VI / "vi_surface_mm.stl"; trimesh.Trimesh(Vs * 1e3, Fs, process=False).export(stl)
    gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0); gmsh.merge(str(stl))
    loop = gmsh.model.geo.addSurfaceLoop([s[1] for s in gmsh.model.getEntities(2)]); gmsh.model.geo.addVolume([loop]); gmsh.model.geo.synchronize()
    gmsh.option.setNumber("Mesh.Algorithm3D", 1); gmsh.option.setNumber("Mesh.Optimize", 1); gmsh.option.setNumber("Mesh.OptimizeNetgen", 1)
    gmsh.option.setNumber("Mesh.MeshSizeMax", HMAX); gmsh.model.mesh.generate(3)
    ntags, ncoord, _ = gmsh.model.mesh.getNodes(); Vg = ncoord.reshape(-1, 3) / 1e3
    et, etags, enodes = gmsh.model.mesh.getElements(3); tets = enodes[list(et).index(4)].reshape(-1, 4)
    sicn = np.array(gmsh.model.mesh.getElementQualities(etags[list(et).index(4)], "minSICN")); gmsh.finalize(); stl.unlink()
    tag2i = {int(t): i for i, t in enumerate(ntags)}; T = np.vectorize(tag2i.get)(tets).astype(np.int64)
    used = np.unique(T); remap = -np.ones(len(Vg), np.int64); remap[used] = np.arange(len(used)); Vg, T = Vg[used], remap[T]
    dd, s2f = cKDTree(Vg).query(Vs); assert dd.max() < 1e-7 and len(np.unique(s2f)) == len(Vs), f"VI surface was remeshed ({dd.max()*1e3} mm)"
    Vg[s2f] = Vs                                                          # undo float32 STL rounding (< 0.1 um)
    vol, q = quality(Vg, T)
    if (vol < 0).any(): T[vol < 0] = T[vol < 0][:, [0, 2, 1, 3]]; vol, q = quality(Vg, T)
    q_raw = {"min": float(q.min()), "n_lt_0.15": int((q < 0.15).sum())}
    # pre-run mesh hygiene (same tool as E23/E24, scripts/20 improve): interior nodes within 2 rings of tets with quality < 0.15 are
    # relocated (surface and connectivity unchanged, all volumes positive)
    seeds = np.unique(T[q < 0.15].ravel()); surf_mask = np.zeros(len(Vg), bool); surf_mask[s2f] = True
    if len(seeds):
        import importlib.util
        spec = importlib.util.spec_from_file_location("fvi", ROOT / "scripts/20_fem_variant_inputs.py"); fvi = importlib.util.module_from_spec(spec); spec.loader.exec_module(fvi)
        Vo, moved, _ = fvi.improve(Vg, T, s2f, seeds.tolist(), rings=2, sweeps=6)
        vo, qo = quality(Vo, T); assert np.abs(Vo[s2f] - Vs).max() == 0 and (vo > 0).all()
        bad = T[q < 0.15]; q_raw["bad_tets_all_surface_nodes"] = int(surf_mask[bad].all(1).sum())
        q_raw["optimised"] = {"min": float(qo.min()), "median": float(np.median(qo)), "relocated_interior_nodes": int(len(moved))}
        q_raw["kept"] = "optimised" if qo.min() > q.min() + 1e-6 else "raw (optimisation does not raise the minimum)"
        if qo.min() > q.min() + 1e-6: Vg, vol, q = Vo, vo, qo
    # ---- origin and distal sets on VI surface vertices ----
    femur = trimesh.load(FV / "femur_ground.obj", process=False)
    sd_f = trimesh.proximity.signed_distance(femur, Vs) * 1e3            # + = inside femur (mm)
    tend = [trimesh.Trimesh(to_g(M.poly_arrays(M.read_vtp(W / f"meshes/reference/{n}.vtp", triangulate=True))[0]),
                            M.poly_arrays(M.read_vtp(W / f"meshes/reference/{n}.vtp", triangulate=True))[1], process=False) for n in ("quadriceps_tendon", "patella")]
    d_t = np.min([np.abs(trimesh.proximity.signed_distance(m, Vs)) for m in tend], axis=0) * 1e3
    hgt = (Vs[:, 1] - Vs[:, 1].min()) / np.ptp(Vs[:, 1])
    d_orig = D_ORIG; orig = np.where((np.abs(sd_f) < d_orig) & (hgt > 1 / 3))[0]
    if len(orig) < 30: d_orig = 4.0; orig = np.where((np.abs(sd_f) < d_orig) & (hgt > 1 / 3))[0]
    inside = np.where(sd_f > 0)[0]; orig = np.union1d(orig, inside)
    d_dist = D_DIST; dist = np.where(d_t < d_dist)[0]
    for fb in (4.0, 6.0):
        if len(dist) >= 10: break
        d_dist = fb; dist = np.where(d_t < d_dist)[0]
    assert len(dist) >= 10, "no VI insertion patch found within 6 mm"
    overlap = np.intersect1d(orig, dist); orig = np.setdiff1d(orig, dist)
    wv = lumped_area(Vs, Fs, dist); wv = wv / wv.sum()
    fib = laplace_fibres(Vg, T, s2f[orig], s2f[dist])
    np.savetxt(VI / "nodes.txt", Vg, fmt="%.9f"); np.savetxt(VI / "elems.txt", T, fmt="%d"); np.savetxt(VI / "fibres.txt", fib, fmt="%.7f")
    np.savetxt(VI / "orig_nodes.txt", s2f[orig], fmt="%d"); np.savetxt(VI / "surface_to_fem.txt", s2f, fmt="%d")
    np.savetxt(VI / "dist_springs.txt", np.c_[s2f[dist], wv], fmt=["%d", "%.8f"]); np.savetxt(VI / "surface_tris.txt", Fs, fmt="%d")
    # ---- VL distal weights for the distributed attachment (same 23 nodes as the plate; nodes also proximal are skipped, as in the model) ----
    z = np.load(FV / "vl_sim.npz"); dist_s = z["dist_surf"]; s2f_vl = z["surf2fem"]; prox = set(np.loadtxt(FV / "prox_nodes.txt").astype(int).ravel().tolist())
    keep = np.array([i for i, s in enumerate(dist_s) if int(s2f_vl[s]) not in prox])
    wl = lumped_area(z["surf_V_g"], z["surf_F"], dist_s[keep]); wl = wl / wl.sum()
    np.savetxt(OUT / "vl_dist_weights.txt", np.c_[s2f_vl[dist_s[keep]], wl], fmt=["%d", "%.8f"])
    assert set(s2f_vl[dist_s[keep]].tolist()) == set(np.loadtxt(FV / "dist_nodes.txt").astype(int).ravel().tolist()) - prox
    # initial clearance VL rest surface <-> VI surface
    sd_vl = trimesh.proximity.signed_distance(vi, z["surf_V_g"]) * 1e3
    rep = {"rules": __doc__.strip(), "vi_surface": surf,
           "vi_tet_mesh": {"n_nodes": int(len(Vg)), "n_tets": int(len(T)), "volume_ml": float(vol.sum() * 1e6), "inverted": int((vol <= 0).sum()),
                           "quality_mean_ratio": {"min": float(q.min()), "p01": float(np.percentile(q, 1)), "median": float(np.median(q))},
                           "gmsh_minSICN": {"min": float(sicn.min()), "p01": float(np.percentile(sicn, 1))}, "before_optimisation": q_raw, "hmax_mm": HMAX, "surface_preserved_exactly": True},
           "vi_origin": {"d_mm": d_orig, "n_surface_vertices": int(len(orig)), "of_which_initially_inside_femur": int(len(inside)),
                         "max_initial_femur_overlap_mm": float(max(sd_f.max(), 0)), "removed_because_also_distal": int(len(overlap)),
                         "area_cm2": float(lumped_area(Vs, Fs, orig).sum() * 1e4), "height_fraction_range": [float(hgt[orig].min()), float(hgt[orig].max())]},
           "vi_distal": {"d_mm": d_dist, "n_surface_vertices": int(len(dist)), "area_cm2": float(lumped_area(Vs, Fs, dist).sum() * 1e4),
                         "weight_range": [float(wv.min()), float(wv.max())]},
           "vl_distributed_distal": {"n_nodes": int(len(keep)), "area_cm2": float(lumped_area(z["surf_V_g"], z["surf_F"], dist_s[keep]).sum() * 1e4),
                                     "weight_range": [float(wl.min()), float(wl.max())]},
           "vl_vi_initial_clearance_mm": {"min": float(-sd_vl.max()), "vl_vertices_inside_vi": int((sd_vl > 0).sum())},
           "provenance": "VI surface: MIM-DT reconstruction of the published UM labels (de-overlapped, scripts/08f); attachment sets: image-derived contact proxies + anatomical prior (not confirmed insertions)"}
    (REP / "inputs.json").write_text(json.dumps(rep, indent=1))
    print(json.dumps({k: v for k, v in rep.items() if k != "rules"}, indent=1))




def revision_r1():
    """E30 revision r1 (declared 2026-12-04 after all pre-registered DVI dynamic runs failed; frozen before any r1 run).
    Diagnosis: every inverted VI element lies distally (height 0.03-0.12) between the insertion strip (tendon contact, height 0.053-0.263)
    and fixed origin nodes (13 'initially inside femur' nodes at ~0.10; the rule origin starts at 1/3). The 37.5 mm patellar excursion at
    47.5 deg must be absorbed by 8-23 mm of tissue. r1 changes ONLY the two sets, on the identical VI mesh (vi/ nodes, elems):
      origin    = rule vertices (within D_ORIG of the femur, height > 1/3) plus vertices initially inside the femur ABOVE 1/3 height only;
                  vertices inside the femur below 1/3 stay free (overlap <= 0.69 mm, resolved by the compliant VI-femur contact);
      insertion = tendon/patella-contact vertices in the distal half of that strip (height <= the strip median), area-weighted as before.
    Fibres: same Laplace construction on the new sets. Output inputs/vi_r1/, report results/fem_boundary/inputs_r1.json."""
    src, dst = VI, OUT / "vi_r1"; assert not dst.exists(), f"{dst} exists"
    V = np.loadtxt(src / "nodes.txt"); T = np.loadtxt(src / "elems.txt").astype(int); s2f = np.loadtxt(src / "surface_to_fem.txt").astype(int)
    Fs = np.loadtxt(src / "surface_tris.txt").astype(int); Vs = V[s2f]
    femur = trimesh.load(FV / "femur_ground.obj", process=False); sd_f = trimesh.proximity.signed_distance(femur, Vs) * 1e3
    tend = []
    for n in ("quadriceps_tendon", "patella"):
        a, f = M.poly_arrays(M.read_vtp(W / f"meshes/reference/{n}.vtp", triangulate=True)); tend.append(trimesh.Trimesh(to_g(a), f, process=False))
    d_t = np.min([np.abs(trimesh.proximity.signed_distance(m, Vs)) for m in tend], axis=0) * 1e3
    hgt = (Vs[:, 1] - Vs[:, 1].min()) / np.ptp(Vs[:, 1])
    orig = np.union1d(np.where((np.abs(sd_f) < D_ORIG) & (hgt > 1 / 3))[0], np.where((sd_f > 0) & (hgt > 1 / 3))[0])
    strip = np.where(d_t < D_DIST)[0]; hmed = float(np.median(hgt[strip])); dist = strip[hgt[strip] <= hmed]
    orig = np.setdiff1d(orig, dist)
    wv = lumped_area(Vs, Fs, dist); wv = wv / wv.sum(); fib = laplace_fibres(V, T, s2f[orig], s2f[dist])
    dst.mkdir(parents=True)
    for f in ("nodes.txt", "elems.txt", "surface_to_fem.txt", "surface_tris.txt"): (dst / f).write_bytes((src / f).read_bytes())
    np.savetxt(dst / "fibres.txt", fib, fmt="%.7f"); np.savetxt(dst / "orig_nodes.txt", s2f[orig], fmt="%d")
    np.savetxt(dst / "dist_springs.txt", np.c_[s2f[dist], wv], fmt=["%d", "%.8f"])
    from scipy.spatial import cKDTree
    gap, _ = cKDTree(Vs[orig]).query(Vs[dist])
    rep = {"rules": revision_r1.__doc__.strip(), "origin": {"n": int(len(orig)), "height_range": [float(hgt[orig].min()), float(hgt[orig].max())],
           "inside_femur_left_free": int(((sd_f > 0) & (hgt <= 1 / 3)).sum())}, "insertion": {"n": int(len(dist)), "strip_median_height": hmed,
           "height_range": [float(hgt[dist].min()), float(hgt[dist].max())], "area_cm2": float(lumped_area(Vs, Fs, dist).sum() * 1e4)},
           "insertion_to_nearest_origin_mm": {"min": float(gap.min() * 1e3), "median": float(np.median(gap) * 1e3)}, "vi_height_mm": float(np.ptp(Vs[:, 1]) * 1e3)}
    (REP / "inputs_r1.json").write_text(json.dumps(rep, indent=1)); print(json.dumps({k: v for k, v in rep.items() if k != "rules"}, indent=1))


if __name__ == "__main__":
    import sys
    revision_r1() if sys.argv[1:] == ["--rev", "r1"] else main()
