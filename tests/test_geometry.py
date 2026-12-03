import numpy as np
from mimdt.geometry import LPS_TO_RAS, apply, rigid_inverse, frame, similarity_umeyama, nrrd_affine_lps


def test_lps_ras_roundtrip():
    p = np.array([[10.0, -20.0, 30.0]])
    assert np.allclose(apply(LPS_TO_RAS, p), [[-10, 20, 30]])
    assert np.allclose(apply(LPS_TO_RAS @ LPS_TO_RAS, p), p)


def test_nrrd_affine_matches_um_header():
    hdr = {"space": "left-posterior-superior",
           "space directions": np.array([[0, 1.1538, 0], [0, 0, -1.1538], [-1.2, 0, 0]]),
           "space origin": np.array([71.16, -210.5, 189.33])}
    A = nrrd_affine_lps(hdr)
    # voxel (0,0,1) moves 1.2 mm toward patient right (-L)
    assert np.allclose(apply(A, [[0, 0, 1]]) - apply(A, [[0, 0, 0]]), [[-1.2, 0, 0]])


def test_rigid_inverse_and_frame():
    T = frame([1, 2, 3], [1, 0.2, 0], [0, 1, 0.1])
    R = T[:3, :3]
    assert np.allclose(R.T @ R, np.eye(3)) and np.isclose(np.linalg.det(R), 1)
    assert np.allclose(rigid_inverse(T) @ T, np.eye(4))


def test_umeyama_recovers_similarity():
    rng = np.random.default_rng(1)
    X = rng.normal(size=(30, 3))
    th = 0.7
    R = np.array([[np.cos(th), -np.sin(th), 0], [np.sin(th), np.cos(th), 0], [0, 0, 1]])
    Y = 1.3 * X @ R.T + [5, -2, 1]
    T, s, R2, t = similarity_umeyama(X, Y)
    assert np.isclose(s, 1.3) and np.allclose(R2, R) and np.allclose(apply(T, X), Y)
