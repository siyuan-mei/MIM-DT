"""E26 regression tests for the strict / forensic FEM run readers (src/mimdt/fem_runs.py), with deliberately bad fixtures."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from mimdt.fem_runs import RunError, read_completed_run, read_partial_run  # noqa: E402

N_NODES = 5
COLS = ("frame,t_sim_s,t_traj_s,knee_deg,activation,volume_rel,min_detF,max_detF,elem_min_detF,n_inverted,tendon_Fx,tendon_Fy,tendon_Fz,"
        "tendon_F_N,prox_Rx,prox_Ry,prox_Rz,contact_femur_Fx,contact_femur_Fy,contact_femur_Fz,contact_obst_Fx,contact_obst_Fy,contact_obst_Fz,"
        "n_contact_femur,n_contact_obst,plate_x,plate_y,plate_z,max_node_speed_mps,wall_s")
REST = np.arange(N_NODES * 3, dtype=float).reshape(N_NODES, 3) * 0.01


def make_run(d, tag="r", K=4, *, markers=1, marker_frames=None, rows=None, payload=None, after_marker=None, stdout="ok\n", order="<f4"):
    d.mkdir(parents=True, exist_ok=True)
    lines = ["restInverted 0", "incompressibility soft=AUTO hard=OFF (model setting OFF)",
             "contact compliance 1.000e-05 m/N damping 1.000e+01 Ns/m c10 5000.0 kappa 1.000e+07 ktendon 200000.0 dt 0.0020",
             f"nodes {N_NODES} elements 2 prox 1 dist 1 contactFemur true obst x traj y samples 3 tEnd 2.0600"]
    mk = f"COMPLETED t=2.0600 frames={K if marker_frames is None else marker_frames} worstMinJ=0.50000 elem=1 at t=2.0000 wall=1.0"
    lines += [mk] * markers
    if after_marker: lines.append(after_marker)
    (d / f"{tag}_log.txt").write_text("\n".join(lines) + "\n")
    if rows is None:
        rows = []
        for i in range(K):
            v = [i, 2.0 + 0.02 * i, 0.02 * i, 10, 0.1, 1e-4, 0.5, 1.2, 1, 0, 1, 0, 0, 100 + i] + [0] * 11 + [1, 1] + [0, 0, 0] + [0, 1]
            v = v[:30]; rows.append(",".join(str(x) for x in v))
    (d / f"{tag}_frames.csv").write_text(COLS + "\n" + "\n".join(rows) + "\n")
    X = np.stack([REST + 1e-3 * i for i in range(K)]).astype(order) if payload is None else payload
    X.tofile(d / f"{tag}_nodes.f32") if isinstance(X, np.ndarray) else (d / f"{tag}_nodes.f32").write_bytes(X)
    (d / f"{tag}.stdout").write_text(stdout)
    return d


def test_good_run_accepted(tmp_path):
    r = read_completed_run(make_run(tmp_path / "m" / "a"), "r", N_NODES, expect_t_end=2.06, rest_nodes=REST)
    assert r.n_frames == 4 and r.nodes.shape == (4, N_NODES, 3) and r.warnings == []
    assert np.allclose(r.nodes[2], REST + 2e-3, atol=1e-6)


def test_legacy_repeated_marker_is_flagged_not_rejected(tmp_path):
    r = read_completed_run(make_run(tmp_path / "a", markers=3), "r", N_NODES)
    assert r.warnings == ["legacy_repeated_marker:3"]


@pytest.mark.parametrize("kw,msg", [
    (dict(markers=0), "no COMPLETED"),
    (dict(after_marker="frame 50 tau=1.0"), "not the last"),
    (dict(marker_frames=5), "rows"),
    (dict(stdout="maspack.matrix.NumericalException: Inverted elements\n"), "solver failure"),
])
def test_bad_markers_rejected(tmp_path, kw, msg):
    with pytest.raises(RunError, match=msg):
        read_completed_run(make_run(tmp_path / "a", **kw), "r", N_NODES)


def _rows(K=4, mutate=None):
    rows = []
    for i in range(K):
        v = [i, 2.0 + 0.02 * i, 0.02 * i, 10, 0.1, 1e-4, 0.5, 1.2, 1, 0, 1, 0, 0, 100 + i] + [0] * 16
        if mutate: mutate(i, v)
        rows.append(",".join(str(x) for x in v))
    return rows


@pytest.mark.parametrize("mut,msg", [
    (lambda i, v: v.__setitem__(0, i + (1 if i == 3 else 0)), "contiguous"),
    (lambda i, v: v.__setitem__(13, float("nan") if i == 2 else v[13]), "non-finite"),
    (lambda i, v: v.__setitem__(2, 0.0 if i == 2 else v[2]), "t_traj_s not strictly"),
    (lambda i, v: v.__setitem__(9, 1 if i == 1 else 0), "inverted"),
    (lambda i, v: v.__setitem__(6, -0.01 if i == 1 else 0.5), "det F <= 0"),
])
def test_bad_csv_rejected(tmp_path, mut, msg):
    with pytest.raises(RunError, match=msg):
        read_completed_run(make_run(tmp_path / "a", rows=_rows(mutate=mut)), "r", N_NODES)


def test_short_payload_rejected_not_trimmed(tmp_path):
    X = np.stack([REST] * 3).astype("<f4")                               # one frame missing
    with pytest.raises(RunError, match="payload"):
        read_completed_run(make_run(tmp_path / "a", payload=X), "r", N_NODES)


def test_big_endian_payload_rejected(tmp_path):
    X = (np.stack([REST + 0.37 for _ in range(4)])).astype(">f4")
    with pytest.raises(RunError, match="byte order|outside"):
        read_completed_run(make_run(tmp_path / "a", payload=X), "r", N_NODES, rest_nodes=REST)


def test_wrong_mesh_rejected(tmp_path):
    with pytest.raises(RunError, match="nodes"):
        read_completed_run(make_run(tmp_path / "a"), "r", N_NODES + 1)


def test_wrong_end_time_rejected(tmp_path):
    with pytest.raises(RunError, match="requested end"):
        read_completed_run(make_run(tmp_path / "a"), "r", N_NODES, expect_t_end=3.0)


def test_partial_reader_returns_labelled_prefix(tmp_path):
    d = make_run(tmp_path / "a", markers=0)
    p = d / "r_nodes.f32"; p.write_bytes(p.read_bytes()[: 2 * N_NODES * 12 + 7])   # 2 complete frames + trailing bytes
    out = read_partial_run(d, "r", N_NODES)
    assert out["partial"] and not out["completed_marker"] and out["prefix_frames"] == 2 and out["payload_trailing_bytes"] == 7
    assert out["nodes"].shape == (2, N_NODES, 3)


def _load_script(name):
    import importlib.util, os
    os.environ.setdefault("MIMDT_WORK", "/nonexistent")
    spec = importlib.util.spec_from_file_location(name.replace(".py", ""), Path(__file__).resolve().parents[1] / "scripts" / name)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod


def test_convergence_rejects_incompatible_pairs():
    m = _load_script("18b_fem_convergence.py")
    t = np.arange(4) * 0.02
    mk = lambda tt, kn, ac: np.rec.fromarrays([tt, kn, ac, np.ones(len(tt)) * 100, np.ones(len(tt)) * 0.5],
                                              names=["t_traj_s", "knee_deg", "activation", "tendon_F_N", "min_detF"])
    rest = REST.copy(); A = np.stack([rest] * 4)
    ok = m.cmp(A, mk(t, t, t), rest, A + 1e-3, mk(t, t, t), rest)
    assert ok["frames"] == 4 and abs(ok["surface_rms_mm_max"] - np.sqrt(3)) < 1e-6
    for kw, msg in ((dict(cb=mk(t[:3], t[:3], t[:3]), B=A[:3]), "frame counts"), (dict(cb=mk(t, t + 1, t)), "knee"),
                    (dict(cb=mk(t, t, t + 0.1)), "activation"), (dict(rB=rest + 1e-3), "correspondence")):
        args = dict(A=A, ca=mk(t, t, t), rA=rest, B=A, cb=mk(t, t, t), rB=rest); args.update(kw)
        with pytest.raises(m.Incompatible, match=msg):
            m.cmp(args["A"], args["ca"], args["rA"], args["B"], args["cb"], args["rB"])


def test_section_nesting_detector():
    sq = lambda s: np.array([[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]], float)
    import importlib.util, sys as _s
    src = (Path(__file__).resolve().parents[1] / "scripts/18_fem_trajectory_analysis.py").read_text()
    ns = {"np": np}; exec(src[src.index("def _inside"):src.index("def section_metrics")], ns)
    assert ns["_inside"](sq(1)[0], sq(2)) and not ns["_inside"](sq(2)[0], sq(1))
