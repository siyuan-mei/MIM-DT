import numpy as np
from mimdt.seg_metrics import compare


def ball(shape, c, r):
    g = np.indices(shape).transpose(1, 2, 3, 0)
    return ((g - c) ** 2).sum(-1) <= r * r


def test_identical_masks():
    m = ball((40, 40, 40), (20, 20, 20), 8)
    o = compare(m, m, (1, 1, 1))
    assert o["dice"] == 1 and o["hd95_mm"] == 0 and o["assd_mm"] == 0 and o["rve"] == 0


def test_shifted_ball_distances_scale_with_spacing():
    a = ball((40, 40, 40), (20, 20, 20), 8)
    b = ball((40, 40, 40), (22, 20, 20), 8)
    o1 = compare(a, b, (1, 1, 1)); o2 = compare(a, b, (2, 1, 1))
    assert 0 < o1["dice"] < 1
    assert o1["hd95_mm"] <= 2.0 + 1e-6 and np.isclose(o2["hd95_mm"], 2 * o1["hd95_mm"], rtol=0.35)


def test_empty_prediction_flagged():
    b = ball((20, 20, 20), (10, 10, 10), 4)
    o = compare(np.zeros_like(b), b, (1, 1, 1))
    assert o["status"] == "missed" and o["dice"] == 0 and np.isnan(o["hd95_mm"])
    assert compare(np.zeros_like(b), np.zeros_like(b), (1, 1, 1))["status"] == "both_empty"
