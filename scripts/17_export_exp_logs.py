"""Validate the curated experiment archive (docs/exp_logs.json) and export it for the Exp Logs web page.

Usage:  python3 -I scripts/17_export_exp_logs.py [--check]      (--check: validate only, write nothing)
Output: web/public/demo-data/exp_logs.json   (stdlib only; runs on the login node)

Schema (schema_version 1)
-------------------------
Top level: {"schema_version": 1, "repository": url, "source_note": str, "experiments": [Experiment, ...]}

Experiment (all keys required unless marked optional):
  id              "E01" … (unique, pattern E\\d{2,3}; also the page anchor #E01)
  date            "YYYY-MM-DD" ("" allowed only while status == "in_progress")
  stage           pipeline stage, e.g. "P2", "V2", "V3"
  rq              list of "RQ1".."RQ4" or "infrastructure"
  title           {"en": str, "zh": str}
  status          completed | partial | failed | blocked | in_progress
  evidence        list of evidence classes (kept separate, may be empty):
                    measured   – measured data (MRI, EMG, motion capture …)
                    numerical  – numerical / reproducibility check (solver verification, IK reproduction …)
                    published  – agreement with a published reference or pipeline output
                    in_vivo    – agreement with independent in-vivo observations of the subject
                    target     – proposed target (not a result)
  source          source case / action (data set, subject, trial)
  code            list of repository paths (globs allowed) – must exist
  inputs, outputs list of {"path": str, "units": str}; repository paths must exist; paths starting with "$"
                  (e.g. $MIMDT_WORK/…, $MIMDT_DATA/…) are off-repository and only recorded
  command         exact command (string)
  slurm           list of Slurm job ids (strings of digits)
  metric          metric definition;  baseline;  result   (strings; values quoted as recorded)
  interpretation  {"en": str, "zh": str}
  failures        optional list of {"run", "reason", "resolution"}      (failed runs are kept, never dropped)
  sensitivity     optional list of {"parameter", "values", "effect"}
  blocker         optional {"attempted", "reason", "best_result", "missing_input", "acceptance_test"}
                  (required when status == "blocked")
Derived on export: "log_anchor" (GitHub slug of the matching '## Exx' heading in docs/research_log.md, or null).
Header metadata on export: "token_usage" = docs/token_usage.json copied verbatim (Claude token usage aggregate written by
scripts/30_token_usage.py; rendered above the first experiment on /logs/; null when the file is absent).

Completed / partial / failed / blocked entries must have non-empty source, code, command, metric and result.

Adding or updating an entry: edit docs/exp_logs.json, then run this script (it fails with a list of problems).
"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "docs/exp_logs.json"
OUT = ROOT / "web/public/demo-data/exp_logs.json"
LOG = ROOT / "docs/research_log.md"
USAGE = ROOT / "docs/token_usage.json"

STATUS = {"completed", "partial", "failed", "blocked", "in_progress"}
EVIDENCE = {"measured", "numerical", "published", "in_vivo", "target"}
RQ = {"RQ1", "RQ2", "RQ3", "RQ4", "infrastructure"}
REQUIRED = ["id", "date", "stage", "rq", "title", "status", "evidence", "source", "code", "inputs", "outputs",
            "command", "slurm", "metric", "baseline", "result", "interpretation"]
FILLED_WHEN_DONE = ["source", "code", "command", "metric", "result"]
BLOCKER_KEYS = ["attempted", "reason", "best_result", "missing_input", "acceptance_test"]


def gh_slug(heading: str) -> str:
    """GitHub-style heading anchor: lowercase, drop punctuation except '-', spaces → '-'."""
    s = heading.strip().lower()
    s = re.sub(r"[^\w\- ]", "", s, flags=re.UNICODE)
    return s.replace(" ", "-")


def log_anchors(text: str) -> dict:
    out = {}
    for line in text.splitlines():
        m = re.match(r"^##\s+(E\d{2,3})\b(.*)$", line)
        if m:
            out[m.group(1)] = gh_slug(line[3:])
    return out


def repo_path_ok(p: str) -> bool:
    if p.startswith("$") or p.startswith("http"):
        return True
    return bool(glob.glob(str(ROOT / p)))


def validate(doc: dict, anchors: dict) -> list:
    errs = []
    if doc.get("schema_version") != 1:
        errs.append("schema_version must be 1")
    exps = doc.get("experiments")
    if not isinstance(exps, list) or not exps:
        return errs + ["experiments must be a non-empty list"]
    seen = set()
    for i, e in enumerate(exps):
        eid = e.get("id", f"#{i}")
        for k in REQUIRED:
            if k not in e:
                errs.append(f"{eid}: missing '{k}'")
        if not re.fullmatch(r"E\d{2,3}", str(eid)):
            errs.append(f"{eid}: bad id")
        if eid in seen:
            errs.append(f"{eid}: duplicate id")
        seen.add(eid)
        st = e.get("status")
        if st not in STATUS:
            errs.append(f"{eid}: bad status {st!r}")
        if e.get("date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", e["date"]):
            errs.append(f"{eid}: bad date")
        if not e.get("date") and st != "in_progress":
            errs.append(f"{eid}: date required unless in_progress")
        for ev in e.get("evidence", []):
            if ev not in EVIDENCE:
                errs.append(f"{eid}: bad evidence class {ev!r}")
        for r in e.get("rq", []):
            if r not in RQ:
                errs.append(f"{eid}: bad rq {r!r}")
        for k in ("title", "interpretation"):
            v = e.get(k, {})
            if not isinstance(v, dict) or set(v) != {"en", "zh"}:
                errs.append(f"{eid}: '{k}' must be {{en, zh}}")
        if not (e.get("title", {}) or {}).get("en") or not (e.get("title", {}) or {}).get("zh"):
            errs.append(f"{eid}: title en/zh must be non-empty")
        if st != "in_progress":
            for k in FILLED_WHEN_DONE:
                if not e.get(k):
                    errs.append(f"{eid}: '{k}' must be filled for status {st}")
            if not e.get("interpretation", {}).get("en"):
                errs.append(f"{eid}: interpretation.en must be filled for status {st}")
        for p in e.get("code", []):
            if not repo_path_ok(p):
                errs.append(f"{eid}: code path not found: {p}")
        for k in ("inputs", "outputs"):
            for io in e.get(k, []):
                if not isinstance(io, dict) or "path" not in io or "units" not in io:
                    errs.append(f"{eid}: {k} entries need path + units")
                elif not repo_path_ok(io["path"]):
                    errs.append(f"{eid}: {k} path not found: {io['path']}")
        for j in e.get("slurm", []):
            if not re.fullmatch(r"\d+", str(j)):
                errs.append(f"{eid}: bad slurm id {j!r}")
        for f in e.get("failures", []):
            if set(f) != {"run", "reason", "resolution"}:
                errs.append(f"{eid}: failure entries need run, reason, resolution")
        for s in e.get("sensitivity", []):
            if set(s) != {"parameter", "values", "effect"}:
                errs.append(f"{eid}: sensitivity entries need parameter, values, effect")
        b = e.get("blocker")
        if st == "blocked" and not b:
            errs.append(f"{eid}: status blocked requires a blocker record")
        if b is not None:
            for k in BLOCKER_KEYS:
                if not b.get(k):
                    errs.append(f"{eid}: blocker.{k} must be filled")
            if re.fullmatch(r"\s*no dynamic mri\.?\s*", b.get("reason", ""), flags=re.I):
                errs.append(f"{eid}: blocker reason must be concrete (not just 'no dynamic MRI')")
        if st != "in_progress" and eid not in anchors:
            errs.append(f"{eid}: no '## {eid}' heading in docs/research_log.md")
    return errs


def main(argv):
    doc = json.loads(SRC.read_text(encoding="utf-8"))
    anchors = log_anchors(LOG.read_text(encoding="utf-8"))
    errs = validate(doc, anchors)
    if errs:
        print("exp_logs.json invalid:\n  " + "\n  ".join(errs))
        return 1
    for e in doc["experiments"]:
        e["log_anchor"] = anchors.get(e["id"])
    usage = json.loads(USAGE.read_text(encoding="utf-8")) if USAGE.exists() else None
    if usage is not None and (usage.get("schema_version") != 1 or usage.get("kind") != "claude_token_usage"):
        print("docs/token_usage.json: unexpected schema (expected schema_version 1, kind claude_token_usage)")
        return 1
    doc["token_usage"] = usage                     # verbatim copy: the web header and the research-log block share it
    n = len(doc["experiments"])
    if "--check" not in argv:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {OUT.relative_to(ROOT)} ({n} experiments)")
    else:
        print(f"ok ({n} experiments)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
