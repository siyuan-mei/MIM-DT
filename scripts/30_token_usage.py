"""Claude token usage of the MIM-DT project, aggregated from Claude Code session transcripts (header metadata of the
experiment record, not an experiment).

Refresh (single command, run from the repository root right before the final commit):

    python3 -I scripts/30_token_usage.py --write-docs && python3 -I scripts/17_export_exp_logs.py

  1. reads the JSONL transcripts under ~/.claude/projects/ (override: --projects DIR),
  2. writes docs/token_usage.json (aggregates only),
  3. --write-docs: refreshes the block between <!-- token-usage:start --> / <!-- token-usage:end --> right under the
     title of docs/research_log.md (markers are created on first run),
  4. script 17 copies docs/token_usage.json verbatim into web/public/demo-data/exp_logs.json (key "token_usage"),
     which the /logs/ page renders above the first experiment.

Options: --cutoff ISO (default: latest attributed record timestamp, so identical input gives identical output),
         --release-start ISO (default: first user record containing RELEASE_MARKER), --project-start ISO (default:
         date of the first git commit), --out PATH, --log PATH, --check (print only, write nothing).

Counting rules (Anthropic Messages API usage semantics)
-------------------------------------------------------
* Attribution: a record belongs to MIM-DT when its `cwd` lies inside a MIM_DT / MIM-DT checkout (a path component
  named MIM_DT or MIM-DT, optionally with a suffix such as MIM-DT-web). Everything else is ignored. Main-thread,
  resumed and sub-agent (isSidechain) records all count.
* One API call = one `requestId` (fallback: `message.id`). Streaming writes the same assistant message several
  times, resumed/forked sessions copy earlier records into new files: such duplicates are collapsed, keeping the copy
  with the largest usage (never summed). The call time is the earliest timestamp of its copies.
* Only assistant records with `message.usage` from Claude models (model name starts with "claude"); synthetic
  records (`<synthetic>`), API-error placeholders and zero-usage records are skipped. Summary/compaction records
  carry no usage and are never added.
* total = input_tokens + cache_creation_input_tokens + cache_read_input_tokens + output_tokens. The
  cache_creation.ephemeral_5m/1h sub-buckets are a breakdown of cache_creation_input_tokens and are not added again;
  usage.iterations is likewise not added on top of the top-level fields.
* "Tokens counted across requests including cache reads; not unique text, not cost."

The output contains no conversation text, commands, paths, user names, session ids or file names. Standard library
only; runs on the login node in a few seconds.
"""
import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/token_usage.json"
LOG = ROOT / "docs/research_log.md"
SCHEMA_VERSION = 1
RELEASE_ID = "v5"
RELEASE_MARKER = "MIM-DT final delivery audit and visual polish"
PROJECT_RE = re.compile(r"(^|[/\\])MIM[-_]DT([-_][^/\\]*)?([/\\]|$)")
COMPONENTS = ("input", "cache_creation", "cache_read", "output")
START, END = "<!-- token-usage:start -->", "<!-- token-usage:end -->"
LABEL = {"en": "Claude token usage", "zh": "Claude Token 用量"}
UNIT_NOTE = {"en": "tokens counted across requests including cache reads; not unique text, not cost",
             "zh": "按请求累计的 token 数（含缓存读取）；不代表去重文本量，也不代表费用"}
METHOD = ("Claude Code session transcripts (JSONL); records attributed to MIM-DT by working directory inside the "
          "MIM_DT checkout; one API call per requestId (fallback message.id), duplicates from streaming, resumed/forked "
          "sessions and sub-agent copies collapsed to the copy with the largest usage (not summed); Claude models only, "
          "synthetic/error/zero-usage records skipped; total = input + cache_creation + cache_read + output "
          "(ephemeral 5m/1h sub-buckets and usage.iterations not added again); summary/compaction records never added.")


# ---------------------------------------------------------------- parsing helpers
def parse_ts(s):
    if not s or not isinstance(s, str):
        return None
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc)


def iso(d):
    return None if d is None else d.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def in_project(cwd):
    return isinstance(cwd, str) and bool(PROJECT_RE.search(cwd))


def usage_parts(u):
    """Four inclusive components of one Messages API usage object (sub-buckets are not added again)."""
    g = lambda k: int(u.get(k) or 0) if isinstance(u.get(k), (int, float)) else 0
    return {"input": g("input_tokens"), "cache_creation": g("cache_creation_input_tokens"),
            "cache_read": g("cache_read_input_tokens"), "output": g("output_tokens")}


def user_text(msg):
    c = msg.get("content") if isinstance(msg, dict) else None
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        return "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    return ""


def iter_records(projects):
    """Yield (file_order, line_no, record) for every JSON line of every transcript, in a fixed order."""
    files = sorted(p for p in Path(projects).rglob("*.jsonl") if p.is_file())
    for fi, f in enumerate(files):
        with open(f, encoding="utf-8", errors="replace") as fh:
            for li, line in enumerate(fh):
                line = line.strip()
                if not line:
                    continue
                try:
                    r = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(r, dict):
                    yield fi, li, r


# ---------------------------------------------------------------- aggregation
def collect(projects, marker=RELEASE_MARKER):
    """Scan transcripts once. Returns distinct calls plus coverage facts (all timestamps as datetimes)."""
    groups = {}
    stats = {"usage_records_seen": 0, "skipped_non_claude": 0, "skipped_zero_usage": 0}
    earliest = latest = None
    release_start = None
    compactions = []
    for fi, li, r in iter_records(projects):
        if not in_project(r.get("cwd")):
            continue
        ts = parse_ts(r.get("timestamp"))
        if ts is not None:
            earliest = ts if earliest is None or ts < earliest else earliest
            latest = ts if latest is None or ts > latest else latest
        typ = r.get("type")
        if typ == "user" and marker and ts is not None and marker in user_text(r.get("message")):
            release_start = ts if release_start is None or ts < release_start else release_start
        if typ == "system" and r.get("subtype") == "compact_boundary" and ts is not None:
            compactions.append((ts, r.get("uuid")))
        if typ != "assistant" or r.get("isApiErrorMessage"):
            continue
        msg = r.get("message") if isinstance(r.get("message"), dict) else {}
        u = msg.get("usage")
        if not isinstance(u, dict):
            continue
        stats["usage_records_seen"] += 1
        model = str(msg.get("model") or "")
        if not model.startswith("claude"):
            stats["skipped_non_claude"] += 1
            continue
        parts = usage_parts(u)
        tot = sum(parts.values())
        if tot == 0:
            stats["skipped_zero_usage"] += 1
            continue
        key = r.get("requestId") or msg.get("id")
        if not key or ts is None:
            stats["skipped_zero_usage"] += 1          # unidentifiable / undated: cannot be deduplicated safely
            continue
        cand = {"parts": parts, "total": tot, "ts": ts, "side": bool(r.get("isSidechain")),
                "session": r.get("sessionId"), "agent": r.get("agentId") if r.get("isSidechain") else None,
                "model": model, "order": (fi, li), "copies": 1}
        g = groups.get(key)
        if g is None:
            groups[key] = cand
            continue
        g["copies"] += 1
        first_ts = min(g["ts"], ts)
        main_copy = (not g["side"]) or (not cand["side"])
        # keep the copy with the final (largest) usage; ties -> earliest file position (deterministic)
        if (cand["total"], cand["parts"]["output"]) > (g["total"], g["parts"]["output"]):
            cand["copies"] = g["copies"]
            g = groups[key] = cand
        g["ts"] = first_ts
        if main_copy:                                  # a call seen in a main-thread file is a main-thread call
            g["side"], g["agent"] = False, None
    # distinct compaction events (resumed sessions may copy the boundary record)
    comp = sorted({u or iso(t): t for t, u in compactions}.values())
    return {"calls": list(groups.values()), "stats": stats, "earliest": earliest, "latest": latest,
            "release_start": release_start, "compactions": comp}


def scope(calls, lo, hi):
    sel = [c for c in calls if (lo is None or c["ts"] >= lo) and c["ts"] <= hi]
    if not sel:
        return None
    out = {k: sum(c["parts"][k] for c in sel) for k in COMPONENTS}
    out = {"total": sum(out.values()), **out}
    out["n_calls"] = len(sel)
    out["n_sessions"] = len({c["session"] for c in sel if c["session"]})
    out["n_subagent_calls"] = sum(1 for c in sel if c["side"])
    out["n_subagents"] = len({(c["session"], c["agent"]) for c in sel if c["side"] and c["agent"]})
    out["first_call"], out["last_call"] = iso(min(c["ts"] for c in sel)), iso(max(c["ts"] for c in sel))
    models = {}
    for c in sel:
        models[c["model"]] = models.get(c["model"], 0) + 1
    out["calls_by_model"] = dict(sorted(models.items()))
    return out


def git_first_commit():
    try:
        out = subprocess.run(["git", "log", "--reverse", "--format=%aI"], cwd=ROOT, capture_output=True, text=True,
                             timeout=30).stdout.split()
        return parse_ts(out[0]) if out else None
    except Exception:
        return None


def human(n):
    for div, suf in ((1e9, "B"), (1e6, "M"), (1e3, "k")):
        if n >= div:
            return f"{n / div:.1f} {suf}"
    return str(n)


def aggregate(projects, cutoff=None, release_start=None, project_start=None, marker=RELEASE_MARKER):
    data = collect(projects, marker)
    calls = data["calls"]
    if cutoff is None:
        cutoff = max((c["ts"] for c in calls), default=data["latest"])
        cutoff_source = "latest attributed record"
    else:
        cutoff_source = "explicit --cutoff"
    rel_start = release_start or data["release_start"]
    proj = scope(calls, None, cutoff) if cutoff else None
    rel = scope(calls, rel_start, cutoff) if (cutoff and rel_start) else None
    in_cut = [c for c in calls if cutoff and c["ts"] <= cutoff]
    n_copies = sum(c["copies"] for c in in_cut)
    earliest = data["earliest"]
    history_complete = bool(earliest and project_start and earliest <= project_start)
    comp = [t for t in data["compactions"] if cutoff and t <= cutoff]
    complete = bool(proj) and history_complete and not comp
    if not proj:
        reason = "no_records"
    elif not history_complete:
        reason = "history_missing"
    elif comp:
        reason = "unlogged_compactions"
    else:
        reason = None
    sess = proj["n_sessions"] if proj else 0
    agents = proj["n_subagents"] if proj else 0
    a, b = iso(earliest), iso(cutoff)
    ps = iso(project_start) if project_start else "unknown"
    if not proj:
        note = {"en": "No verifiable Claude usage records attributable to MIM-DT were found.",
                "zh": "未找到可归属于 MIM-DT 的可核实 Claude 用量记录。"}
    else:
        if history_complete:
            en = (f"Transcripts start at {a}, before the first commit ({ps}), and run to the cutoff {b}: "
                  f"{sess} session(s), {agents} sub-agent(s), {proj['n_calls']} distinct API calls.")
            zh = (f"会话记录始于 {a}（早于首次提交 {ps}），至截止时间 {b}：共 {sess} 个会话、{agents} 个子代理、"
                  f"{proj['n_calls']} 次去重后的 API 调用。")
        else:
            en = (f"Earliest surviving transcript record is {a}; the project started {ps}, so earlier usage is missing. "
                  f"Audited interval {a} – {b}: {sess} session(s), {agents} sub-agent(s), {proj['n_calls']} distinct API calls.")
            zh = (f"现存最早的会话记录为 {a}，而项目始于 {ps}，此前的用量缺失。审计区间 {a} – {b}："
                  f"共 {sess} 个会话、{agents} 个子代理、{proj['n_calls']} 次去重后的 API 调用。")
        if comp:
            en += (f" {len(comp)} automatic context-compaction call(s) are recorded without token usage and are not "
                   "counted; any other background request not written to the transcripts is not counted either, so "
                   "the total is a lower bound.")
            zh += (f"另有 {len(comp)} 次自动上下文压缩调用在记录中没有 token 用量，未计入；其他未写入会话记录的后台请求"
                   "同样未计入，因此总数为下限。")
        note = {"en": en, "zh": zh}
    return {
        "schema_version": SCHEMA_VERSION,
        "kind": "claude_token_usage",
        "label": LABEL,
        "unit_note": UNIT_NOTE,
        "generated_by": "scripts/30_token_usage.py",
        "cutoff": b,
        "cutoff_source": cutoff_source,
        "release": {"id": RELEASE_ID, "window_start": iso(rel_start), "window_end": b,
                    "start_rule": f"timestamp of the first MIM-DT user record containing '{marker}'"
                    if release_start is None else "explicit --release-start"},
        "scopes": {"project": proj, "release": rel},
        "coverage": {"earliest_record": a, "latest_record": iso(data["latest"]), "project_start": iso(project_start),
                     "project_start_rule": "date of the first git commit", "history_complete": history_complete,
                     "unlogged_compactions": len(comp), "complete": complete, "reason": reason, "note": note},
        "dedup": {"key": "requestId, fallback message.id",
                  "usage_records_seen": data["stats"]["usage_records_seen"],
                  "records_in_window": n_copies, "distinct_calls": len(in_cut),
                  "duplicate_records_removed": n_copies - len(in_cut),
                  "skipped_non_claude": data["stats"]["skipped_non_claude"],
                  "skipped_zero_or_unidentified": data["stats"]["skipped_zero_usage"]},
        "method": METHOD,
    }


# ---------------------------------------------------------------- research-log header block
def fmt_int(n):
    return f"{n:,}"


def docs_block(agg):
    p, r, c = agg["scopes"]["project"], agg["scopes"]["release"], agg["coverage"]
    L = [START, f"> **{LABEL['en']} · {LABEL['zh']}** — header metadata of this record, not an experiment. "
         "Generated by `scripts/30_token_usage.py` from `docs/token_usage.json`; do not edit by hand.", ">"]
    if not p:
        L += ["> - No verifiable usage yet · 暂无可核实用量", END]
        return "\n".join(L)
    n, h = fmt_int(p["total"]), human(p["total"])
    if c["complete"]:
        L.append(f"> - **Project total: {n} tokens** ({h}) · 项目累计：{n} tokens")
    else:
        why_en, why_zh = (("some calls unlogged", "部分调用未记录用量") if c.get("reason") == "unlogged_compactions"
                          else ("history incomplete", "历史记录不完整"))
        L.append(f"> - **Verified project total: at least {n} tokens** ({h}; {why_en}) · "
                 f"项目已核实累计：至少 {n} tokens（{why_zh}）")
    rid = agg["release"]["id"].upper()
    if r:
        rn = fmt_int(r["total"])
        L.append(f"> - **This release ({rid}): {rn} tokens** ({human(r['total'])}; since {agg['release']['window_start']}, "
                 f"included in the project total) · 本次发布（{rid}）：{rn} tokens（已计入项目累计）")
    else:
        L.append(f"> - This release ({rid}): no verifiable usage yet · 本次发布（{rid}）：暂无可核实用量")
    L.append(f"> - Cutoff {agg['cutoff']} · {c['note']['en']}")
    row = lambda s: " | ".join(fmt_int(s[k]) for k in COMPONENTS) + f" | {fmt_int(s['total'])} | {s['n_calls']}"
    L += ["> - Breakdown — tokens counted across requests including cache reads; not unique text, not cost:", ">",
          "> | scope | input | cache creation | cache read | output | total | calls |",
          "> |---|---:|---:|---:|---:|---:|---:|",
          f"> | project | {row(p)} |"]
    if r:
        L.append(f"> | {rid} | {row(r)} |")
    L.append(END)
    return "\n".join(L)


def write_docs(agg, log_path):
    text = Path(log_path).read_text(encoding="utf-8")
    block = docs_block(agg)
    if START in text and END in text:
        i, j = text.index(START), text.index(END) + len(END)
        text = text[:i] + block + text[j:]
    else:
        lines = text.split("\n")
        k = next((i for i, x in enumerate(lines) if x.startswith("# ")), 0)
        lines[k + 1:k + 1] = ["", block]
        text = "\n".join(lines)
    Path(log_path).write_text(text, encoding="utf-8")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--projects", default=str(Path.home() / ".claude" / "projects"))
    ap.add_argument("--cutoff"); ap.add_argument("--release-start"); ap.add_argument("--project-start")
    ap.add_argument("--marker", default=RELEASE_MARKER)
    ap.add_argument("--out", default=str(OUT)); ap.add_argument("--log", default=str(LOG))
    ap.add_argument("--write-docs", action="store_true"); ap.add_argument("--check", action="store_true")
    a = ap.parse_args(argv)
    for name in ("cutoff", "release_start", "project_start"):
        v = getattr(a, name)
        if v is not None and parse_ts(v) is None:
            ap.error(f"--{name.replace('_', '-')}: not an ISO timestamp: {v!r}")
    agg = aggregate(a.projects, cutoff=parse_ts(a.cutoff), release_start=parse_ts(a.release_start),
                    project_start=parse_ts(a.project_start) if a.project_start else git_first_commit(), marker=a.marker)
    s = json.dumps(agg, ensure_ascii=False, indent=1) + "\n"
    p, r, d = agg["scopes"]["project"], agg["scopes"]["release"], agg["dedup"]
    print(f"cutoff {agg['cutoff']} | project {fmt_int(p['total']) if p else 'n/a'} | release "
          f"{fmt_int(r['total']) if r else 'n/a'} (since {agg['release']['window_start']}) | calls {d['distinct_calls']} "
          f"| duplicates removed {d['duplicate_records_removed']} | complete {agg['coverage']['complete']} "
          f"({agg['coverage']['reason']})")
    if a.check:
        return 0
    Path(a.out).write_text(s, encoding="utf-8")
    print(f"wrote {a.out}")
    if a.write_docs:
        write_docs(agg, a.log)
        print(f"refreshed header block in {a.log}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
