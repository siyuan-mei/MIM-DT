"""Coordinate conventions.

Imaging data (DICOM, NRRD) use LPS patient coordinates in mm; NIfTI uses RAS mm.
OpenSim uses body-fixed frames in meters (x anterior, y superior, z right for the
right limb). All conversions are explicit 4x4 homogeneous matrices.
"""
import numpy as np

LPS_TO_RAS = np.diag([-1.0, -1.0, 1.0, 1.0])
RAS_TO_LPS = LPS_TO_RAS.copy()  # self-inverse


def nrrd_affine_lps(header) -> np.ndarray:
    """Voxel index (i,j,k) -> LPS mm, from a pynrrd header (space directions / origin)."""
    if header.get("space") not in ("left-posterior-superior", "LPS"):
        raise ValueError(f"unexpected NRRD space {header.get('space')}")
    dirs = np.asarray([d for d in header["space directions"] if d is not None and not
                       (isinstance(d, float) and np.isnan(d))], float)
    dirs = dirs[~np.isnan(dirs).any(axis=1)]
    A = np.eye(4)
    A[:3, :3] = dirs.T  # columns = physical step per voxel index
    A[:3, 3] = np.asarray(header["space origin"], float)
    return A


def apply(T: np.ndarray, pts: np.ndarray) -> np.ndarray:
    pts = np.asarray(pts, float)
    return pts @ T[:3, :3].T + T[:3, 3]


def spacing_from_affine(A: np.ndarray) -> np.ndarray:
    return np.linalg.norm(A[:3, :3], axis=0)


def rigid_inverse(T: np.ndarray) -> np.ndarray:
    Ti = np.eye(4)
    Ti[:3, :3] = T[:3, :3].T
    Ti[:3, 3] = -T[:3, :3].T @ T[:3, 3]
    return Ti


def frame(origin, x_axis_hint, y_axis) -> np.ndarray:
    """Right-handed orthonormal frame: y exact, x orthogonalized from hint, z = x × y.
    Returns 4x4 local->world."""
    y = np.asarray(y_axis, float); y /= np.linalg.norm(y)
    x = np.asarray(x_axis_hint, float); x = x - x.dot(y) * y; x /= np.linalg.norm(x)
    z = np.cross(x, y)
    T = np.eye(4)
    T[:3, 0], T[:3, 1], T[:3, 2], T[:3, 3] = x, y, z, origin
    return T


def similarity_umeyama(src: np.ndarray, dst: np.ndarray, with_scale=True):
    """Least-squares similarity (s,R,t) with dst ≈ s R src + t (Umeyama 1991)."""
    src, dst = np.asarray(src, float), np.asarray(dst, float)
    mu_s, mu_d = src.mean(0), dst.mean(0)
    xs, xd = src - mu_s, dst - mu_d
    C = xd.T @ xs / len(src)
    U, S, Vt = np.linalg.svd(C)
    D = np.eye(3)
    if np.linalg.det(U) * np.linalg.det(Vt) < 0:
        D[2, 2] = -1
    R = U @ D @ Vt
    s = (S * np.diag(D)).sum() / (xs ** 2).sum() * len(src) if with_scale else 1.0
    t = mu_d - s * R @ mu_s
    T = np.eye(4); T[:3, :3] = s * R; T[:3, 3] = t
    return T, s, R, t
