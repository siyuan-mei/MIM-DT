"""E23-E26 regressions on the committed failure-investigation results (results/fem_diag/*.json).
They pin the documented conclusions so that a regenerated analysis that changes them fails loudly."""
import json
from pathlib import Path

import pytest

R = Path(__file__).resolve().parents[1] / "results/fem_diag"
J = lambda n: json.load(open(R / n))


def test_force_range_is_a_sampling_difference_not_a_different_run():
    a = J("extrema_audit.json")
    cyc = next(r for r in a["runs"] if r["tag"] == "M3_uci_cycle")
    assert cyc["recorded_frames"] == 110 and abs(cyc["frame_dt_s"] - 0.02) < 1e-9
    assert round(cyc["frames"]["tendon_F_N_min"], 1) == 101.4 and round(cyc["frames"]["tendon_F_N_max"], 1) == 640.7
    assert round(cyc["sampled_step5"]["tendon_F_N_min"], 1) == 135.3                     # the E17 number came from every 5th frame
    clip = next(c for c in a["clips"] if c["id"] == "uci_cycle_active")
    assert clip["run"] == "M3_uci_cycle" and clip["n_frames"] == 110 and abs(clip["tendon_F_N_min"] - 101.36) < 0.01


def test_promotion_gate_frame42():
    g = J("promotion_gate.json")
    f = g["frame42"]
    assert abs(f["paired_rms_mm"] - 16.487) < 0.001 and f["active"]["knee_deg"] == pytest.approx(26.6) and f["admissible"]
    for arm in ("active", "passive"):
        assert f[arm]["n_inverted"] == 0 and f[arm]["J_min"] >= 0.2 and max(f[arm]["penetration_mm"].values()) <= 2.0
    assert g["representative_frame_by_rule"]["frame"] == 42
    assert 42 not in g["inadmissible_frames"]


def test_v1_failures_reproduced_and_dispositioned():
    s = J("diag_summary.json")["v1_runs"]
    assert s["R_act_a1.0"]["status"] == "FAILED" and s["R_act_a1.0"]["worst_J_elem"] == 3447            # original element reproduced
    assert s["R16_act_a1.0"]["worst_J_elem"] == 3447                                                     # thread-independent
    assert s["V_a1.0_dt0.5ms"]["status"] == "COMPLETED" and s["V_a1.0_dt0.5ms"]["worst_J"] > 0.2       # numerical recovery
    for t in ("V_a1.0_mesh_s2539", "V_a1.0_distwide", "V_a1.0_incompNODAL"):                           # not element-specific
        assert s[t]["status"] == "FAILED" and s[t]["worst_J_elem"] != 3447
    assert s["C_h10_a0.2_dt0.5ms"]["status"] == "FAILED"                                               # h10: not a time-step artefact
