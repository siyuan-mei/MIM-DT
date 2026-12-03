"""Experiment archive: the curated source validates, failures/blockers are retained, and the validator rejects bad entries."""
import copy
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("exp_logs", ROOT / "scripts/17_export_exp_logs.py")
X = importlib.util.module_from_spec(spec)
spec.loader.exec_module(X)

DOC = json.loads((ROOT / "docs/exp_logs.json").read_text(encoding="utf-8"))
ANCH = X.log_anchors((ROOT / "docs/research_log.md").read_text(encoding="utf-8"))


def by_id(doc, eid):
    return next(e for e in doc["experiments"] if e["id"] == eid)


def test_curated_archive_is_valid():
    assert X.validate(DOC, ANCH) == []


def test_ids_cover_research_log_and_reserved_entries():
    ids = [e["id"] for e in DOC["experiments"]]
    assert ids == sorted(ids) and len(ids) == len(set(ids))
    for i in range(1, 16):
        assert f"E{i:02d}" in ids and f"E{i:02d}" in ANCH          # every logged experiment is archived
    for i in range(16, 23):
        assert f"E{i:02d}" in ids                                   # reserved V3 entries exist


def test_failed_runs_and_sensitivity_are_kept():
    e12 = by_id(DOC, "E12")
    runs = " ".join(f["run"] for f in e12["failures"])
    assert "act_a1.0" in runs and "retry" in runs and "mesh_h10" in runs
    assert any(s["parameter"] == "c10" for s in e12["sensitivity"])
    assert by_id(DOC, "E05")["status"] == "failed"
    assert e12["blocker"]["acceptance_test"]


def test_github_slug_matches_heading_rules():
    assert X.gh_slug("E01 — 2026-12-03 · P0 environment audit · infrastructure") == "e01--2026-12-03--p0-environment-audit--infrastructure"


def test_validator_rejects_bad_entries():
    bad = copy.deepcopy(DOC)
    e = by_id(bad, "E06")
    e["status"] = "done"                       # invalid status
    e["evidence"] = ["validated"]              # invalid evidence class
    e["code"] = ["scripts/does_not_exist.py"]  # missing path
    dup = copy.deepcopy(by_id(bad, "E07")); bad["experiments"].append(dup)
    blk = by_id(bad, "E09"); blk["status"] = "blocked"; blk["blocker"]["reason"] = "No dynamic MRI."
    errs = "\n".join(X.validate(bad, ANCH))
    for frag in ["bad status", "bad evidence class", "code path not found", "duplicate id", "must be concrete"]:
        assert frag in errs, frag


def test_completed_entry_requires_result():
    bad = copy.deepcopy(DOC)
    e = by_id(bad, "E16"); e["status"] = "completed"; e["date"] = "2026-12-03"; e["result"] = ""
    errs = "\n".join(X.validate(bad, ANCH))
    assert "E16: 'result' must be filled" in errs
