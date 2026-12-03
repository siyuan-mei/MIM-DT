"""Distal boundary motion of the vastus lateralis shared by the geometric (A) and FEM (B) models.

The distal VL region joins the quadriceps tendon, which does not rotate rigidly with the patella: it stays
aligned with the muscle's line of action while the patella tilts around the trochlea. The distal target
motion is therefore defined by (i) the trajectory of the VL insertion point p_ins (OpenSim path point
vaslat_r-P3, fixed in the patella body; TPS-personalized) and (ii) the minimal rotation that maps the
reference line of action (c_prox -> p_ins,0) onto the current one (c_prox -> p_ins,t). All in femur frame.
"""
import numpy as np


def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = float(a @ b); s = np.linalg.norm(v)
    if s < 1e-12:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * ((1 - c) / s ** 2)


def line_of_action_transform(c_prox, p_ins0, p_ins_t):
    """4x4 (femur frame): x -> p_ins_t + R (x - p_ins0), R aligns (p_ins0 - c_prox) to (p_ins_t - c_prox)."""
    R = rot_between(p_ins0 - c_prox, p_ins_t - c_prox)
    A = np.eye(4); A[:3, :3] = R; A[:3, 3] = p_ins_t - R @ p_ins0
    return A


def insertion_in_patella(warped_points, o_lps, M_lps2g, Tf_ref, Tp_ref, point="vaslat_r-P3"):
    """Patella-local coordinates (FK patella frame at the MRI pose) of the TPS-personalized insertion point."""
    p = next(q for q in warped_points if q["point"] == point)
    pg = (np.asarray(p["lps_tps_mm"]) - o_lps) @ M_lps2g.T / 1000.0
    return (np.linalg.inv(Tp_ref) @ np.r_[pg, 1.0])[:3]
