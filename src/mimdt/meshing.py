"""Surface reconstruction from labelmaps and mesh quality assessment (VTK).

Primary method: binary mask -> vtkDiscreteFlyingEdges3D (isosurface between label and background,
evaluated on the voxel lattice) -> vtkWindowedSincPolyDataFilter (low-pass, non-shrinking smoothing)
-> transform voxel index space to LPS mm with the image affine.
Flying Edges is chosen over classic Marching Cubes because it is VTK's multi-threaded, topologically
equivalent implementation of the same isosurface; the discrete variant avoids interpolating between
different label values.
"""
import numpy as np
import vtk
from vtk.util import numpy_support as ns
from scipy.spatial import cKDTree


def mask_to_polydata(mask: np.ndarray, affine: np.ndarray, smooth_iter=20, passband=0.1, pad=2):
    """Return a vtkPolyData surface in physical coordinates (affine: voxel index -> mm)."""
    idx = np.argwhere(mask)
    if len(idx) == 0:
        return None
    lo = np.maximum(idx.min(0) - pad, 0)
    hi = np.minimum(idx.max(0) + pad + 1, mask.shape)
    sub = np.zeros(tuple(hi - lo + 2 * pad), np.uint8)
    sub[pad:pad + (hi - lo)[0], pad:pad + (hi - lo)[1], pad:pad + (hi - lo)[2]] = mask[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
    off = lo - pad
    im = vtk.vtkImageData()
    im.SetDimensions(*sub.shape)
    im.SetSpacing(1, 1, 1); im.SetOrigin(0, 0, 0)
    im.GetPointData().SetScalars(ns.numpy_to_vtk(sub.ravel(order="F"), deep=True, array_type=vtk.VTK_UNSIGNED_CHAR))
    fe = vtk.vtkDiscreteFlyingEdges3D()
    fe.SetInputData(im); fe.SetValue(0, 1); fe.ComputeNormalsOff(); fe.Update()
    poly = fe.GetOutput()
    if smooth_iter > 0:
        sm = vtk.vtkWindowedSincPolyDataFilter()
        sm.SetInputData(poly); sm.SetNumberOfIterations(smooth_iter); sm.SetPassBand(passband)
        sm.BoundarySmoothingOff(); sm.FeatureEdgeSmoothingOff(); sm.NonManifoldSmoothingOn()
        sm.NormalizeCoordinatesOn(); sm.Update()
        poly = sm.GetOutput()
    pts = ns.vtk_to_numpy(poly.GetPoints().GetData()).astype(np.float64) + off
    world = pts @ affine[:3, :3].T + affine[:3, 3]
    poly.GetPoints().SetData(ns.numpy_to_vtk(world, deep=True))
    # consistent outward normals / orientation
    cl = vtk.vtkCleanPolyData(); cl.SetInputData(poly); cl.Update()
    tri = vtk.vtkTriangleFilter(); tri.SetInputData(cl.GetOutput()); tri.Update()
    nm = vtk.vtkPolyDataNormals(); nm.SetInputData(tri.GetOutput()); nm.ConsistencyOn(); nm.AutoOrientNormalsOn()
    nm.SplittingOff(); nm.ComputePointNormalsOn(); nm.Update()
    return nm.GetOutput()


def poly_arrays(poly):
    V = ns.vtk_to_numpy(poly.GetPoints().GetData()).astype(np.float64)
    F = ns.vtk_to_numpy(poly.GetPolys().GetConnectivityArray()).reshape(-1, 3).astype(np.int64)
    return V, F


def arrays_poly(V, F):
    poly = vtk.vtkPolyData()
    p = vtk.vtkPoints(); p.SetData(ns.numpy_to_vtk(np.ascontiguousarray(V, dtype=np.float64), deep=True)); poly.SetPoints(p)
    ca = vtk.vtkCellArray()
    ca.SetData(ns.numpy_to_vtkIdTypeArray(np.arange(0, 3 * len(F) + 1, 3, dtype=np.int64), deep=True),
               ns.numpy_to_vtkIdTypeArray(np.ascontiguousarray(F.ravel(), dtype=np.int64), deep=True))
    poly.SetPolys(ca)
    return poly


def read_stl(path):
    r = vtk.vtkSTLReader(); r.SetFileName(str(path)); r.Update()
    cl = vtk.vtkCleanPolyData(); cl.SetInputData(r.GetOutput()); cl.Update()
    return cl.GetOutput()


def write_vtp(poly, path):
    w = vtk.vtkXMLPolyDataWriter(); w.SetFileName(str(path)); w.SetInputData(poly)
    w.SetDataModeToAppended(); w.SetCompressorTypeToZLib(); w.Write()


def read_vtp(path, triangulate=True):
    r = vtk.vtkXMLPolyDataReader(); r.SetFileName(str(path)); r.Update()
    if not triangulate:
        return r.GetOutput()
    t = vtk.vtkTriangleFilter(); t.SetInputData(r.GetOutput()); t.PassLinesOff(); t.PassVertsOff(); t.Update()
    c = vtk.vtkCleanPolyData(); c.SetInputData(t.GetOutput()); c.Update()
    return c.GetOutput()


def decimate(poly, target_reduction):
    d = vtk.vtkQuadricDecimation(); d.SetInputData(poly); d.SetTargetReduction(target_reduction)
    d.VolumePreservationOn(); d.Update()
    nm = vtk.vtkPolyDataNormals(); nm.SetInputData(d.GetOutput()); nm.SplittingOff(); nm.ConsistencyOn(); nm.Update()
    return nm.GetOutput()


def mesh_quality(poly):
    """Geometric/topological QA of a triangle surface."""
    V, F = poly_arrays(poly)
    out = {"n_vertices": int(len(V)), "n_faces": int(len(F))}
    mp = vtk.vtkMassProperties(); mp.SetInputData(poly); mp.Update()
    out["area_mm2"] = float(mp.GetSurfaceArea()); out["volume_ml"] = float(mp.GetVolume() / 1000)
    # triangle quality / degeneracy
    e = np.stack([V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 1]], V[F[:, 0]] - V[F[:, 2]]], 1)
    L = np.linalg.norm(e, axis=2)
    A2 = np.linalg.norm(np.cross(e[:, 0], -e[:, 2]), axis=1)
    out["degenerate_faces"] = int((A2 < 1e-10).sum())
    # aspect ratio-like: 4*sqrt(3)*Area / sum(L^2) in (0,1]
    q = 2 * np.sqrt(3) * A2 / np.maximum((L ** 2).sum(1), 1e-12)
    out["tri_quality_min"] = float(q.min()); out["tri_quality_p01"] = float(np.percentile(q, 1))
    out["edge_len_mean_mm"] = float(L.mean())
    # boundary / non-manifold edges -> watertightness
    fe = vtk.vtkFeatureEdges(); fe.SetInputData(poly); fe.BoundaryEdgesOn(); fe.NonManifoldEdgesOn()
    fe.FeatureEdgesOff(); fe.ManifoldEdgesOff(); fe.Update()
    out["boundary_or_nonmanifold_edges"] = int(fe.GetOutput().GetNumberOfLines())
    out["watertight"] = out["boundary_or_nonmanifold_edges"] == 0
    cf = vtk.vtkPolyDataConnectivityFilter(); cf.SetInputData(poly); cf.SetExtractionModeToAllRegions(); cf.Update()
    out["connected_components"] = int(cf.GetNumberOfExtractedRegions())
    # Euler characteristic -> genus for closed surfaces
    edges = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
    nE = len(np.unique(edges, axis=0))
    chi = len(V) - nE + len(F)
    out["euler_characteristic"] = int(chi)
    return out


def sample_surface(V, F, n, rng):
    a = 0.5 * np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1)
    f = rng.choice(len(F), n, p=a / a.sum())
    r1, r2 = rng.random(n), rng.random(n)
    s = np.sqrt(r1)
    return (1 - s)[:, None] * V[F[f, 0]] + (s * (1 - r2))[:, None] * V[F[f, 1]] + (s * r2)[:, None] * V[F[f, 2]]


def surface_distance(polyA, polyB, n=40000, seed=0):
    """Symmetric point-to-surface distances (mm) using vtkImplicitPolyDataDistance on samples."""
    rng = np.random.default_rng(seed)
    out = {}
    da = _dist_to(polyB, sample_surface(*poly_arrays(polyA), n, rng))
    db = _dist_to(polyA, sample_surface(*poly_arrays(polyB), n, rng))
    d = np.concatenate([da, db])
    out.update(mean_mm=float(d.mean()), median_mm=float(np.median(d)),
               hd95_mm=float(max(np.percentile(da, 95), np.percentile(db, 95))), max_mm=float(d.max()))
    return out


def _dist_to(poly, pts):
    loc = vtk.vtkCellLocator(); loc.SetDataSet(poly); loc.BuildLocator()
    cp = [0.0, 0.0, 0.0]; cid = vtk.reference(0); sid = vtk.reference(0); d2 = vtk.reference(0.0)
    out = np.empty(len(pts))
    for i, p in enumerate(pts):
        loc.FindClosestPoint(p, cp, cid, sid, d2)
        out[i] = np.sqrt(float(d2))
    return out


def inside_fraction(poly_points_of, poly_closed, max_pts=20000, seed=0):
    """Fraction of vertices of mesh A lying inside closed mesh B (penetration indicator)."""
    V, _ = poly_arrays(poly_points_of)
    rng = np.random.default_rng(seed)
    if len(V) > max_pts:
        V = V[rng.choice(len(V), max_pts, replace=False)]
    pts = vtk.vtkPoints(); pts.SetData(ns.numpy_to_vtk(V, deep=True))
    pd = vtk.vtkPolyData(); pd.SetPoints(pts)
    sel = vtk.vtkSelectEnclosedPoints(); sel.SetInputData(pd); sel.SetSurfaceData(poly_closed)
    sel.SetTolerance(1e-6); sel.Update()
    ins = ns.vtk_to_numpy(sel.GetOutput().GetPointData().GetArray("SelectedPoints"))
    return float(ins.mean())
