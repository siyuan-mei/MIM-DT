"""Regressions for the deformation export chain (E16-E21): mesh identity, units/semantics, no activation clamping,
state coverage of the V1 grid, clip round trip against the solver output, and the 'no rectangular interpolation' guard."""
import json, os
from pathlib import Path
import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web/public/demo-data"; RES = ROOT / "results/deformation"
W = Path(os.environ.get("MIMDT_WORK", "/nonexistent"))
need_work = pytest.mark.skipif(not (W / "fem/vl/nodes.txt").exists(), reason="MIMDT_WORK FEM inputs not available")


def test_audit_mesh_identity_and_semantics():
    a = json.load(open(RES / "audit_export.json"))
    assert a["mesh_identity"]["tris_identical"] and a["mesh_identity"]["max_vertex_mismatch_mm"] < 1e-3
    assert a["fem_states"]["rest_vs_a0_k0_max_mm"] < 1e-3            # fem_states.bin is ABSOLUTE (rest state == V0)
    assert a["fem_states"]["units"] == "m"
    # the V1 grid does not cover the UCI trajectory -> no rectangular (knee x activation) interpolation may be used
    assert a["uci_coverage"]["samples_outside_exported_grid"] > 0
    assert a["active_vs_passive_k0"]["det_R"] == pytest.approx(1.0, abs=1e-9)


def test_trajectories_are_recorded_traces_without_clamping():
    inp = json.load(open(RES / "fem_trajectory_inputs.json"))
    names = {t["name"]: t for t in inp["trajectories"]}
    for k in ("uci_full", "uci_cycle", "uci_cycle_passive", "opencap_passive"): assert k in names
    e = json.load(open(WEB / "signals/emg_uci_n1_seated.json")); a = np.array(e["channels"]["VM"]["activation_50hz"])
    assert names["uci_full"]["activation_range"][1] == pytest.approx(a.max(), abs=1e-6)     # peak kept (0.98), not clamped to a solved grid
    assert names["uci_cycle_passive"]["activation_range"] == [0.0, 0.0]


@need_work
def test_trajectory_file_matches_signal():
    rows = np.loadtxt(W / "fem/traj/uci_full.txt")
    e = json.load(open(WEB / "signals/emg_uci_n1_seated.json"))
    assert np.allclose(rows[:, 2], e["channels"]["VM"]["activation_50hz"], atol=1e-6)
    assert np.allclose(rows[:, 1], e["knee_deg"], atol=1e-5)
    assert np.all(np.diff(rows[:, 0]) > 0)


@need_work
def test_clip_roundtrip_against_solver_nodes():
    idx = json.load(open(WEB / "clips/index.json"))
    surf = json.load(open(WEB / "deformation/vl_surface.json"))
    Tf = np.vstack([np.array(surf["femur_ref_pose"]), [0, 0, 0, 1]]); Tfi = np.linalg.inv(Tf); V0 = np.array(surf["V0_femur_frame"])
    s2f = np.loadtxt(W / "fem/vl/surface_to_fem.txt").astype(int).ravel(); nN = len(np.loadtxt(W / "fem/vl/nodes.txt"))
    for m in idx["clips"]:
        c = json.load(open(WEB / m["file"])); n = c["vl"]["n_frames"]
        q = np.fromfile(WEB / c["vl"]["bin"], np.int16).reshape(n, len(V0), 3)
        X = np.fromfile(W / "fem/vl_traj" / m.get("matrix", "traj_m3") / f"{c['run']}_nodes.f32", np.float32).reshape(-1, nN, 3)
        X = X[::c.get("frame_step", 1)][:n].astype(float)
        S = X[:, s2f] @ Tfi[:3, :3].T + Tfi[:3, 3]
        err = np.abs(V0[None] + q * c["vl"]["scale_m"] - S).max()
        assert err <= c["vl"]["tolerance_m"] * 1.001 + 1e-7, (m["id"], err)          # full mesh, every frame
        assert c["activation"] is None or max(c["activation"]) <= 1.0


def test_clip_runs_completed_and_variants_not_mixed():
    idx = json.load(open(WEB / "clips/index.json")); variants = set()
    summ = json.load(open(RES / "fem_traj_traj_m3.json"))
    for m in idx["clips"]:
        c = json.load(open(WEB / m["file"]))
        assert summ["runs"][c["run"]]["status"] == "COMPLETED"                      # incl. runs from a retry matrix
        variants.add(json.dumps(c["variant"], sort_keys=True))
    assert len(variants) == 1                                                       # one model variant across homepage clips
