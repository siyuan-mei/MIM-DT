import numpy as np
from mimdt.boundary import line_of_action_transform, rot_between


def test_rotation_maps_direction_and_is_proper():
    rng = np.random.default_rng(3)
    for _ in range(20):
        a, b = rng.normal(size=3), rng.normal(size=3)
        R = rot_between(a, b)
        assert np.allclose(R @ (a / np.linalg.norm(a)), b / np.linalg.norm(b), atol=1e-9)
        assert np.allclose(R.T @ R, np.eye(3), atol=1e-9) and np.isclose(np.linalg.det(R), 1)


def test_line_of_action_transform_moves_insertion_and_keeps_alignment():
    c = np.array([0.0, 0.3, 0.0]); p0 = np.array([0.0, 0.0, 0.02]); pt = np.array([-0.02, -0.04, 0.015])
    A = line_of_action_transform(c, p0, pt)
    assert np.allclose(A[:3, :3] @ p0 + A[:3, 3], pt)
    d0 = (p0 - c) / np.linalg.norm(p0 - c); dt = (pt - c) / np.linalg.norm(pt - c)
    assert np.allclose(A[:3, :3] @ d0, dt)
    assert np.allclose(line_of_action_transform(c, p0, p0), np.eye(4))
