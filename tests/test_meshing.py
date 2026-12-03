import numpy as np
from mimdt import meshing as M


def test_sphere_reconstruction_volume_area_and_placement():
    r = 12.0
    sp = np.array([1.0, 1.0, 1.2])
    g = np.indices((40, 40, 36)).transpose(1, 2, 3, 0) * sp
    c = np.array([20.0, 20.0, 21.0])
    mask = (((g - c) ** 2).sum(-1) <= r * r)
    A = np.diag([*(-sp), 1.0]); A[:3, 3] = [100, 50, -30]  # flipped axes + offset
    poly = M.mask_to_polydata(mask, A)
    q = M.mesh_quality(poly)
    assert q["watertight"] and q["connected_components"] == 1 and q["euler_characteristic"] == 2
    assert abs(q["volume_ml"] * 1000 - 4 / 3 * np.pi * r ** 3) / (4 / 3 * np.pi * r ** 3) < 0.03
    assert abs(q["area_mm2"] - 4 * np.pi * r ** 2) / (4 * np.pi * r ** 2) < 0.06
    V, _ = M.poly_arrays(poly)
    centre_world = A[:3, :3] @ (c / sp) + A[:3, 3]
    assert np.linalg.norm(V.mean(0) - centre_world) < 0.5
    d = M.surface_distance(poly, poly, n=2000)
    assert d["max_mm"] < 1e-6
