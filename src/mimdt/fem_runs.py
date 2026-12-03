"""Strict and forensic readers for driven-FEM run outputs (VLFemTrajectory / VLFemTrajDiag; E26 integrity fixes).

A run <tag> in directory d consists of
  <tag>_log.txt     header lines, optional lowJ/frame lines, and a terminal "COMPLETED t=.. frames=K worstMinJ=.. elem=.. at t=.." marker
  <tag>_frames.csv  header + one row per recorded output frame (frame index 0..K-1)
  <tag>_nodes.f32   K * nNodes * 3 float32 little-endian node positions (m)
  <tag>.stdout      launcher output (optional; solver exceptions are fatal)

`read_completed_run` accepts a run only if every check passes and raises RunError otherwise (it never trims the CSV or the node payload
to a common length). Logs written before the single-marker fix repeat the identical COMPLETED line on the last steps; that legacy form is
accepted only when the markers form the terminal block of the log and agree exactly, and it is reported in `warnings`.
`read_partial_run` is the forensic reader for failed/interrupted runs: it returns the longest complete prefix, labelled as partial.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

MARKER = re.compile(r"^COMPLETED t=([\d.eE+-]+) frames=(\d+) worstMinJ=([\d.eE+-]+) elem=(-?\d+) at t=([\d.eE+-]+)(?: wall=([\d.]+))?\s*$")
FATAL_STDOUT = re.compile(r"(Exception|inverted elements|Unstable velocity|OutOfMemory)")
REQUIRED_COLS = ("frame", "t_sim_s", "t_traj_s", "knee_deg", "activation", "volume_rel", "min_detF", "n_inverted", "tendon_F_N")


class RunError(ValueError):
    """A run output that must not be used as a result."""


@dataclass
class RunRecord:
    tag: str
    directory: Path
    n_nodes: int
    n_frames: int
    marker: dict
    csv: np.ndarray
    nodes: np.ndarray | None
    header: dict
    warnings: list = field(default_factory=list)
    partial: bool = False

    @property
    def key(self):
        """Cache key (matrix, tag, attempt, mesh id): the attempt is the run directory name."""
        return (self.directory.parent.name, self.tag, self.directory.name, self.header.get("mesh_id"))


def mesh_id(mesh_dir) -> str:
    h = hashlib.sha1()
    for f in ("nodes.txt", "elems.txt"):
        h.update(Path(mesh_dir, f).read_bytes())
    return h.hexdigest()[:12]


def parse_header(log_lines):
    hdr = {}
    for l in log_lines[:12]:
        m = re.search(r"nodes (\d+) elements (\d+)", l)
        if m: hdr["log_nodes"], hdr["log_elements"] = int(m.group(1)), int(m.group(2))
        m = re.search(r"tEnd ([\d.]+)", l)
        if m: hdr["t_end"] = float(m.group(1))
        m = re.search(r"\bdt ([\d.]+)", l)
        if m: hdr["dt"] = float(m.group(1))
    return hdr


def _markers(lines):
    idx = [i for i, l in enumerate(lines) if l.startswith("COMPLETED")]
    return idx, [MARKER.match(lines[i]) for i in idx]


def _read_csv(p):
    txt = Path(p).read_text().splitlines()
    if not txt: raise RunError(f"{p.name}: empty CSV")
    cols = txt[0].strip().split(",")
    rows = [l.split(",") for l in txt[1:] if l.strip()]
    return cols, rows


def read_completed_run(d, tag, n_nodes, *, mesh_dir=None, expect_t_end=None, load_nodes=True, max_abs_m=10.0, rest_nodes=None) -> RunRecord:
    d = Path(d); warn = []
    logp = d / f"{tag}_log.txt"
    if not logp.exists(): raise RunError(f"{tag}: log missing")
    lines = [l.rstrip("\n") for l in logp.read_text().splitlines() if l.strip()]
    idx, ms = _markers(lines)
    if not idx: raise RunError(f"{tag}: no COMPLETED marker")
    if any(m is None for m in ms): raise RunError(f"{tag}: malformed COMPLETED marker")
    if idx[-1] != len(lines) - 1: raise RunError(f"{tag}: COMPLETED is not the last log line")
    if idx != list(range(idx[0], len(lines))): raise RunError(f"{tag}: non-marker lines after the first COMPLETED marker")
    sig = {(m.group(2), m.group(3), m.group(4), m.group(5)) for m in ms}
    if len(sig) != 1: raise RunError(f"{tag}: repeated COMPLETED markers disagree")
    if len(ms) > 1: warn.append(f"legacy_repeated_marker:{len(ms)}")
    m = ms[0]
    marker = {"t": float(m.group(1)), "frames": int(m.group(2)), "worst_min_detF": float(m.group(3)), "elem": int(m.group(4)), "t_worst": float(m.group(5))}
    hdr = parse_header(lines)
    if "log_nodes" in hdr and hdr["log_nodes"] != n_nodes: raise RunError(f"{tag}: log reports {hdr['log_nodes']} nodes, mesh has {n_nodes}")
    if mesh_dir is not None:
        hdr["mesh_id"] = mesh_id(mesh_dir)
        ne = sum(1 for l in Path(mesh_dir, "elems.txt").read_text().splitlines() if l.strip())
        if "log_elements" in hdr and hdr["log_elements"] != ne: raise RunError(f"{tag}: log reports {hdr['log_elements']} elements, mesh has {ne}")
    if expect_t_end is not None:
        tol = max(hdr.get("dt", 0.002), 1e-6) * 1.01
        if not (expect_t_end - 1e-9 <= marker["t"] <= expect_t_end + tol): raise RunError(f"{tag}: terminated at t={marker['t']} != requested end {expect_t_end}")
    if marker["worst_min_detF"] <= 0: raise RunError(f"{tag}: worst per-step det F <= 0")
    so = d / f"{tag}.stdout"
    if so.exists():
        bad = [l for l in so.read_text(errors="replace").splitlines() if FATAL_STDOUT.search(l)]
        if bad: raise RunError(f"{tag}: launcher output reports a solver failure: {bad[0][:120]}")
    cols, rows = _read_csv(d / f"{tag}_frames.csv")
    for c in REQUIRED_COLS:
        if c not in cols: raise RunError(f"{tag}: CSV column {c} missing")
    if any(len(r) != len(cols) for r in rows): raise RunError(f"{tag}: ragged CSV row")
    K = marker["frames"]
    if len(rows) != K: raise RunError(f"{tag}: CSV has {len(rows)} rows, marker says {K} frames")
    try:
        A = np.array(rows, dtype=float)
    except ValueError as e:
        raise RunError(f"{tag}: non-numeric CSV value ({e})")
    if not np.isfinite(A).all(): raise RunError(f"{tag}: non-finite CSV value")
    csv = np.rec.fromarrays(A.T, names=[c.replace(".", "") for c in cols])
    if not np.array_equal(csv["frame"].astype(int), np.arange(K)): raise RunError(f"{tag}: frame index not contiguous 0..K-1")
    for c in ("t_sim_s", "t_traj_s"):
        if K > 1 and not (np.diff(csv[c]) > 0).all(): raise RunError(f"{tag}: {c} not strictly increasing")
    if (csv["n_inverted"] != 0).any(): raise RunError(f"{tag}: inverted elements in recorded frames")
    if (csv["min_detF"] <= 0).any(): raise RunError(f"{tag}: min det F <= 0 in recorded frames")
    nb = d / f"{tag}_nodes.f32"
    if not nb.exists(): raise RunError(f"{tag}: node payload missing")
    expect = K * n_nodes * 12
    if nb.stat().st_size != expect: raise RunError(f"{tag}: node payload {nb.stat().st_size} B != frames*nNodes*12 = {expect} B")
    X = None
    if load_nodes:
        X = np.fromfile(nb, dtype="<f4").reshape(K, n_nodes, 3)
        if not np.isfinite(X).all(): raise RunError(f"{tag}: non-finite node position")
        if np.abs(X).max() > max_abs_m: raise RunError(f"{tag}: node positions outside +-{max_abs_m} m (wrong byte order or corrupt payload)")
        if rest_nodes is not None and np.abs(X[0] - rest_nodes).max() > 0.5:
            raise RunError(f"{tag}: first frame is > 0.5 m from the rest mesh (wrong mesh or byte order)")
        X = X.astype(float)
    return RunRecord(tag, d, n_nodes, K, marker, csv, X, hdr, warn)


def read_partial_run(d, tag, n_nodes) -> dict:
    """Forensic reader: longest complete prefix of a failed or interrupted run. Never a result."""
    d = Path(d); out = {"tag": tag, "partial": True}
    logp = d / f"{tag}_log.txt"
    lines = logp.read_text().splitlines() if logp.exists() else []
    out["completed_marker"] = any(l.startswith("COMPLETED") for l in lines)
    out["lowJ"] = [l for l in lines if l.startswith("lowJ")][-3:]
    so = d / f"{tag}.stdout"
    out["solver_messages"] = [l[:200] for l in so.read_text(errors="replace").splitlines() if FATAL_STDOUT.search(l)][:3] if so.exists() else []
    csvp = d / f"{tag}_frames.csv"; n_rows = 0; csv = None
    if csvp.exists():
        cols, rows = _read_csv(csvp)
        good = []
        for r in rows:
            if len(r) != len(cols): break
            try: v = [float(x) for x in r]
            except ValueError: break
            if not np.all(np.isfinite(v)): break
            good.append(v)
        n_rows = len(good)
        if good: csv = np.rec.fromarrays(np.array(good).T, names=[c.replace(".", "") for c in cols])
    nb = d / f"{tag}_nodes.f32"; n_payload = (nb.stat().st_size // (n_nodes * 12)) if nb.exists() else 0
    k = min(n_rows, n_payload)
    out.update({"csv_complete_rows": n_rows, "payload_complete_frames": int(n_payload), "prefix_frames": int(k),
                "payload_trailing_bytes": int(nb.stat().st_size % (n_nodes * 12)) if nb.exists() else 0})
    if k and csv is not None:
        out["prefix_t_traj_s"] = [float(csv["t_traj_s"][0]), float(csv["t_traj_s"][k - 1])]
        out["csv"] = csv[:k]
        out["nodes"] = np.fromfile(nb, dtype="<f4", count=k * n_nodes * 3).reshape(k, n_nodes, 3).astype(float)
    return out
