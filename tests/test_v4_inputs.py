"""V4 regressions for the input path: trajectory input gate (08f), TPS single fit (05), paired anchor (22), EMG display (10)."""
import ast, json, subprocess, sys
from pathlib import Path
import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]


def _funcs(script, names):
    """load selected top-level functions of a pipeline script without executing its module-level I/O."""
    tree = ast.parse((ROOT / script).read_text()); ns = {"np": np}
    code = ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names], type_ignores=[])
    exec(compile(code, script, "exec"), ns); return [ns[n] for n in names]


validate_traj, check_emg_channel = _funcs("scripts/08f_prepare_fem_trajectories.py", ["validate_traj", "check_emg_channel"])


def test_trajectory_gate_accepts_good_and_rejects_bad():
    t = np.arange(10) * 0.02; k = np.linspace(70, 20, 10); a = np.linspace(0, 0.9, 10)
    validate_traj(t, k, a)
    bad = [(t[:-1], k, a), (t, k, a[:-1]), (t, np.r_[k[:-1], np.nan], a), (t[::-1], k, a), (np.r_[t[:5], t[4:9]], k, a),
           (t, k, a + 0.2), (t, k, a - 0.1), (t.reshape(2, 5), k.reshape(2, 5), a.reshape(2, 5)), (t[:1], k[:1], a[:1])]
    for b in bad:
        with pytest.raises(ValueError):
            validate_traj(*b)
    with pytest.raises(ValueError): check_emg_channel(np.zeros(10), "flat")
    with pytest.raises(ValueError): check_emg_channel(np.r_[np.ones(9), np.inf], "inf")


def test_tps_single_fit_differs_from_refit():
    """the audit's seeded SciPy case: replaying the fitted interpolator is exact, refitting to its outputs is not."""
    from scipy.interpolate import RBFInterpolator
    rng = np.random.default_rng(42); train = rng.uniform(-5, 5, (36, 3)); target = train + np.sin(train); query = rng.uniform(-4, 4, (17, 3))
    fit = RBFInterpolator(train, target, kernel="linear", smoothing=1.0, degree=1)
    replay = RBFInterpolator(train, target, kernel="linear", smoothing=1.0, degree=1)
    refit = RBFInterpolator(train, fit(train), kernel="linear", smoothing=1.0, degree=1)
    assert np.abs(replay(query) - fit(query)).max() == 0.0
    assert np.abs(refit(query) - fit(query)).max() > 0.05


def test_stage05_uses_the_fitted_interpolator():
    src = (ROOT / "scripts/05_register_bones_tps.py").read_text()
    assert "fitted_by_body[body](x)" in src and "LEGACY_REFIT" in src
    eff = ROOT / "results/personalization_v4single/tps_singlefit_effect.json"
    if eff.exists():
        e = json.loads(eff.read_text()); assert e["reproducibility_vs_historical_mm"]["max"] == 0.0 and e["path_point_shift_mm"]["max"] < 2.0


def test_paired_anchor_reproduces_from_published_bytes():
    r = subprocess.run([sys.executable, str(ROOT / "scripts/22_paired_anchor.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    a = json.loads((ROOT / "results/deformation/paired_anchor.json").read_text())
    assert a["peak"]["frame"] == 42 and abs(a["peak"]["rms_mm"] - 16.487) < 1.5e-3 and a["knee_identical"] and a["n_vertices"] == 1502


def test_emg_display_is_antialiased_and_solver_arrays_unchanged():
    e = json.loads((ROOT / "web/public/demo-data/signals/emg_uci_n1_seated.json").read_text())
    assert "anti-alias" in e["display_note"] and len(e["channels"]["VM"]["bandpass_mV_250hz"]) == 3825
    assert len(e["channels"]["VM"]["activation_50hz"]) == len(e["time"]) == 765
