"""P3/P8 — Vastus lateralis simulation geometry: surface, tetrahedral mesh (Gmsh), attachment regions,
Laplacian fibre-direction prior. All in the web/OpenSim ground frame (m, MRI pose).

- Simulation surface: reference VL surface (MIM-DT reconstruction from published labels) decimated with
  volume-preserving quadric decimation; Gmsh tetrahedralizes the closed surface WITHOUT remeshing it, so the
  FEM surface nodes are exactly the surface vertices used by the geometric model and the web viewer.
- Attachment candidates (image-derived contact proxies, NOT confirmed insertions):
    proximal = surface vertices within D_ATT of the femur surface, restricted to the proximal 85 % of the VL;
    distal   = surface vertices within D_ATT of the quadriceps tendon or patella.
- Fibre prior: u solves Laplace's equation on the tet mesh with u=0 (proximal) / u=1 (distal); fibre
  direction per element = ∇u/|∇u| (Laplacian rule-based prior, cf. Choi & Blemker 2013). No DTI available.
"""
import json, os, time
from pathlib import Path
import numpy as np
import gmsh
import scipy.sparse as sp
import scipy.sparse.linalg as spla
from scipy.spatial import cKDTree

from mimdt import ROOT
from mimdt import meshing as M

WM = Path(os.environ["MIMDT_WORK"]) / "meshes" / "reference"
SUFFIX = os.environ.get("VL_SUFFIX", "")
OUTW = Path(os.environ["MIMDT_WORK"]) / "fem" / f"vl{SUFFIX}"
OUTR = ROOT / "results" / "deformation"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
TARGET_TRIS = int(os.environ.get("VL_TRIS", 3000))
D_ATT = 2.5  # mm


def tet_quality(V, T):
    """Radius-ratio-like quality in (0,1]: 12*(3V)^(2/3) / sum(l^2)  (=1 for regular tet)."""
    a, b, c, d = (V[T[:, i]] for i in range(4))
    vol = np.einsum("ij,ij->i", np.cross(b - a, c - a), d - a) / 6.0
    e = [b - a, c - a, d - a, c - b, d - b, d - c]
    l2 = sum((x ** 2).sum(1) for x in e)
    q = 12.0 * np.cbrt(9.0 * vol ** 2) / l2
    return vol, q


def laplace_fibres(V, T, prox, dist):
    n = len(V)
    a, b, c, d = (V[T[:, i]] for i in range(4))
    J = np.stack([b - a, c - a, d - a], axis=2)          # (m,3,3) columns = edge vectors
    detJ = np.linalg.det(J); vol = np.abs(detJ) / 6
    Jinv = np.linalg.inv(J)
    Gref = np.array([[-1, -1, -1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], float)  # dN/dxi
    G = np.einsum("kj,mji->mki", Gref, Jinv)              # (m,4,3) physical gradients of shape functions
    Ke = np.einsum("mki,mli->mkl", G, G) * vol[:, None, None]
    rows = np.repeat(T, 4, axis=1).ravel(); cols = np.tile(T, (1, 4)).ravel()
    K = sp.csr_matrix((Ke.ravel(), (rows, cols)), shape=(n, n))
    u = np.zeros(n); fixed = np.zeros(n, bool)
    fixed[prox] = True; fixed[dist] = True; u[dist] = 1.0
    free = ~fixed
    rhs = -K[free][:, fixed] @ u[fixed]
    u[free] = spla.spsolve(K[free][:, free].tocsc(), rhs)
    grad = np.einsum("mki,mk->mi", G, u[T])
    fib = grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-12)
    return u, fib, np.linalg.norm(grad, axis=1)


def main():
    t0 = time.time()
    OUTW.mkdir(parents=True, exist_ok=True); OUTR.mkdir(parents=True, exist_ok=True)
    reg = json.load(open(ROOT / "results/personalization/registration.json"))
    o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
    full = M.read_vtp(WM / "vastus_lateralis.vtp", triangulate=False)
    q_full = M.mesh_quality(full)
    sim = M.decimate(full, 1.0 - TARGET_TRIS / full.GetNumberOfPolys())
    cl = M.vtk.vtkCleanPolyData(); cl.SetInputData(sim); cl.Update(); sim = cl.GetOutput()
    q_sim = M.mesh_quality(sim)
    err = M.surface_distance(full, sim, n=20000)
    assert q_sim["watertight"] and q_sim["connected_components"] == 1, q_sim
    Vs, Fs = M.poly_arrays(sim)
    # ---- Gmsh tetrahedralization of the fixed surface ----
    stl = OUTW / "vl_sim_surface_lps.stl"
    w = M.vtk.vtkSTLWriter(); w.SetFileName(str(stl)); w.SetInputData(sim); w.SetFileTypeToBinary(); w.Write()
    gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0)
    gmsh.merge(str(stl))
    surfs = gmsh.model.getEntities(2)
    loop = gmsh.model.geo.addSurfaceLoop([s[1] for s in surfs]); gmsh.model.geo.addVolume([loop]); gmsh.model.geo.synchronize()
    gmsh.option.setNumber("Mesh.Algorithm3D", 1)           # Delaunay
    gmsh.option.setNumber("Mesh.Optimize", 1); gmsh.option.setNumber("Mesh.OptimizeNetgen", 1)
    gmsh.option.setNumber("Mesh.MeshSizeMax", float(os.environ.get("VL_HMAX", 6.0)))  # mm
    gmsh.model.mesh.generate(3)
    ntags, ncoord, _ = gmsh.model.mesh.getNodes()
    Vg = ncoord.reshape(-1, 3)
    et, etags, enodes = gmsh.model.mesh.getElements(3)
    tets = enodes[list(et).index(4)].reshape(-1, 4)
    tag2i = {int(t): i for i, t in enumerate(ntags)}
    T = np.vectorize(tag2i.get)(tets).astype(np.int64)
    sicn = np.array(gmsh.model.mesh.getElementQualities(etags[list(et).index(4)], "minSICN"))
    gmsh.finalize()
    # keep only nodes used by tets; map surface vertices to FEM nodes (must be exact: surface not remeshed)
    used = np.unique(T); remap = -np.ones(len(Vg), np.int64); remap[used] = np.arange(len(used))
    Vg, T = Vg[used], remap[T]
    d, surf2fem = cKDTree(Vg).query(Vs)
    assert d.max() < 1e-6, f"surface was remeshed (max {d.max()} mm)"
    vol, q = tet_quality(Vg, T)
    if (vol < 0).any():  # orient consistently
        T[vol < 0] = T[vol < 0][:, [0, 2, 1, 3]]; vol, q = tet_quality(Vg, T)
    # ---- attachment candidate regions (on surface vertices) ----
    fem_p = M.read_vtp(WM / "femur.vtp", triangulate=False)
    tend = [M.read_vtp(WM / f"{n}.vtp", triangulate=False) for n in ["quadriceps_tendon", "patella"]]
    d_fem = M._dist_to(fem_p, Vs)
    d_tend = np.minimum(*[M._dist_to(p, Vs) for p in tend])
    s_axis = Vs[:, 2]  # LPS superior coordinate
    hgt = (s_axis - s_axis.min()) / np.ptp(s_axis)
    prox_s = np.where((d_fem < D_ATT) & (hgt > 0.15))[0]
    dist_s = np.where(d_tend < D_ATT)[0]
    prox_s = np.setdiff1d(prox_s, dist_s)
    prox, dist = surf2fem[prox_s], surf2fem[dist_s]
    # ---- Laplacian fibre prior ----
    u, fib, gnorm = laplace_fibres(Vg, T, prox, dist)
    # ---- write everything in ground frame (m) ----
    to_g = lambda P: (P - o) @ M_LPS2G.T / 1000.0
    Vg_g, Vs_g = to_g(Vg), to_g(Vs)
    fib_g = fib @ M_LPS2G.T
    np.savetxt(OUTW / "nodes.txt", Vg_g, fmt="%.9f")
    np.savetxt(OUTW / "elems.txt", T, fmt="%d")
    np.savetxt(OUTW / "fibres.txt", fib_g, fmt="%.7f")
    np.savetxt(OUTW / "prox_nodes.txt", prox, fmt="%d"); np.savetxt(OUTW / "dist_nodes.txt", dist, fmt="%d")
    np.savetxt(OUTW / "surface_tris.txt", Fs, fmt="%d"); np.savetxt(OUTW / "surface_to_fem.txt", surf2fem, fmt="%d")
    np.savez_compressed(OUTW / "vl_sim.npz", nodes_g=Vg_g, elems=T, fibres_g=fib_g, prox=prox, dist=dist, surf_V_g=Vs_g,
                        surf_F=Fs, surf2fem=surf2fem, laplace_u=u, prox_surf=prox_s, dist_surf=dist_s)
    area = lambda idx: float(sum(0.5 * np.linalg.norm(np.cross(Vs[f[1]] - Vs[f[0]], Vs[f[2]] - Vs[f[0]]))
                                 for f in Fs if np.isin(f, idx).all()))
    rep = {"full_surface": {k: q_full[k] for k in ["n_vertices", "n_faces", "volume_ml", "area_mm2", "watertight"]},
           "sim_surface": {k: q_sim[k] for k in ["n_vertices", "n_faces", "volume_ml", "area_mm2", "watertight", "connected_components", "tri_quality_min"]},
           "sim_vs_full_surface_mm": err, "sim_vs_full_volume_rel": (q_sim["volume_ml"] - q_full["volume_ml"]) / q_full["volume_ml"],
           "tet_mesh": {"n_nodes": int(len(Vg)), "n_tets": int(len(T)), "volume_ml": float(vol.sum() / 1000),
                        "volume_vs_surface_rel": float((vol.sum() / 1000 - q_sim["volume_ml"]) / q_sim["volume_ml"]),
                        "inverted": int((vol <= 0).sum()), "quality_radius_ratio": {"min": float(q.min()), "p01": float(np.percentile(q, 1)), "median": float(np.median(q))},
                        "gmsh_minSICN": {"min": float(sicn.min()), "p01": float(np.percentile(sicn, 1)), "median": float(np.median(sicn))},
                        "hmax_mm": float(os.environ.get("VL_HMAX", 6.0)), "surface_preserved_exactly": True},
           "attachments": {"d_att_mm": D_ATT, "proximal_surface_vertices": int(len(prox_s)), "distal_surface_vertices": int(len(dist_s)),
                           "proximal_area_cm2": area(prox_s) / 100, "distal_area_cm2": area(dist_s) / 100,
                           "definition": "contact proxy: VL surface within 2.5 mm of femur (proximal 85%) / quadriceps tendon or patella",
                           "provenance": "image_derived contact + anatomical prior (not confirmed insertions)"},
           "fibres": {"method": "Laplace-Dirichlet field u (0 proximal, 1 distal), direction = grad(u)/|grad(u)|",
                      "provenance": "atlas_prior / rule-based (no DTI)", "grad_norm_p05_p95": [float(np.percentile(gnorm, 5)), float(np.percentile(gnorm, 95))]},
           "frame": "ground (x anterior, y superior, z right), m; origin = registered pelvis origin", "runtime_s": round(time.time() - t0, 1)}
    json.dump(rep, open(OUTR / f"vl_volume_mesh{SUFFIX}.json", "w"), indent=1)
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
