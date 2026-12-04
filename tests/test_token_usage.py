"""Claude token usage aggregator (scripts/30_token_usage.py) on synthetic transcripts: deduplication, cache fields,
sub-agents, resumed sessions, attribution, coverage, window boundaries, determinism and the research-log block."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("token_usage", ROOT / "scripts/30_token_usage.py")
T = importlib.util.module_from_spec(spec)
spec.loader.exec_module(T)

P = "/work/proj/MIM_DT"
FOREIGN = "/work/proj/OtherProject"
MARK = T.RELEASE_MARKER
PSTART = T.parse_ts("2026-01-01T00:00:00Z")


def usage(i=0, cc=0, cr=0, o=0, e5=None, e1=None):
    u = {"input_tokens": i, "cache_creation_input_tokens": cc, "cache_read_input_tokens": cr, "output_tokens": o}
    if e5 is not None or e1 is not None:
        u["cache_creation"] = {"ephemeral_5m_input_tokens": e5 or 0, "ephemeral_1h_input_tokens": e1 or 0}
    u["iterations"] = [dict(u, type="message")]
    return u


def asst(ts, req, u, cwd=P, sid="s1", side=False, agent=None, model="claude-opus-5-5", mid=None):
    r = {"type": "assistant", "timestamp": ts, "requestId": req, "cwd": cwd, "sessionId": sid, "isSidechain": side,
         "message": {"id": mid or f"msg_{req}", "model": model, "role": "assistant", "usage": u}}
    if agent:
        r["agentId"] = agent
    return r


def user(ts, text, cwd=P, sid="s1"):
    return {"type": "user", "timestamp": ts, "cwd": cwd, "sessionId": sid, "message": {"role": "user", "content": text}}


def write(d, name, recs):
    p = Path(d) / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("".join(json.dumps(r) + "\n" for r in recs), encoding="utf-8")


def agg(d, **kw):
    kw.setdefault("project_start", PSTART)
    return T.aggregate(d, **kw)


def test_streaming_duplicates_counted_once_with_final_usage(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [
        user("2026-02-01T10:00:00Z", "start"),
        asst("2026-02-01T10:00:01Z", "req_a", usage(1, 0, 100, 5)),     # partial stream copy
        asst("2026-02-01T10:00:02Z", "req_a", usage(1, 0, 100, 50)),    # final copy (largest usage)
        asst("2026-02-01T10:00:02Z", "req_a", usage(1, 0, 100, 50)),    # same content block written again
        asst("2026-02-01T10:01:00Z", "req_b", usage(2, 10, 200, 20)),
    ])
    a = agg(tmp_path)
    p = a["scopes"]["project"]
    assert p["n_calls"] == 2
    assert p["output"] == 70 and p["input"] == 3 and p["cache_read"] == 300 and p["cache_creation"] == 10
    assert p["total"] == 383
    assert a["dedup"]["duplicate_records_removed"] == 2 and a["dedup"]["distinct_calls"] == 2


def test_message_id_fallback_when_request_id_missing(tmp_path):
    r1 = asst("2026-02-01T10:00:01Z", None, usage(1, 0, 0, 10), mid="msg_x")
    r2 = asst("2026-02-01T10:00:02Z", None, usage(1, 0, 0, 10), mid="msg_x")
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [r1, r2])
    assert agg(tmp_path)["scopes"]["project"]["n_calls"] == 1


def test_cache_sub_buckets_and_iterations_not_double_counted(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [asst("2026-02-01T10:00:00Z", "r1", usage(3, 1000, 5000, 7, e5=400, e1=600))])
    p = agg(tmp_path)["scopes"]["project"]
    assert p["cache_creation"] == 1000                                # not 1000 + 400 + 600
    assert p["total"] == 3 + 1000 + 5000 + 7
    assert p["total"] == sum(p[k] for k in T.COMPONENTS)


def test_parent_and_subagent_sessions(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [asst("2026-02-01T10:00:00Z", "m1", usage(1, 0, 0, 1)),
                                             asst("2026-02-01T10:05:00Z", "m2", usage(1, 0, 0, 1))])
    write(tmp_path, "proj-MIM-DT/s1/subagents/agent-a1.jsonl", [
        asst("2026-02-01T10:01:00Z", "sa1", usage(1, 0, 0, 1), side=True, agent="a1"),
        asst("2026-02-01T10:01:00Z", "sa1", usage(1, 0, 0, 1), side=True, agent="a1"),
        asst("2026-02-01T10:02:00Z", "sa2", usage(1, 0, 0, 1), side=True, agent="a1"),
        asst("2026-02-01T10:00:00Z", "m1", usage(1, 0, 0, 1), side=True, agent="a1"),   # parent call copied into fork
    ])
    write(tmp_path, "proj-MIM-DT/s1/subagents/agent-a2.jsonl", [asst("2026-02-01T10:03:00Z", "sb1", usage(1, 0, 0, 1), side=True, agent="a2")])
    p = agg(tmp_path)["scopes"]["project"]
    assert p["n_calls"] == 5 and p["n_subagent_calls"] == 3 and p["n_subagents"] == 2 and p["n_sessions"] == 1
    assert p["total"] == 10


def test_resumed_session_copying_earlier_records(tmp_path):
    first = [user("2026-02-01T09:00:00Z", "hello"), asst("2026-02-01T09:00:05Z", "r1", usage(1, 10, 100, 5)),
             asst("2026-02-01T09:01:00Z", "r2", usage(1, 10, 200, 5))]
    resumed = [dict(r, sessionId="s2") for r in first] + [asst("2026-02-02T09:00:00Z", "r3", usage(1, 0, 300, 5), sid="s2")]
    write(tmp_path, "proj-MIM-DT/s1.jsonl", first)
    write(tmp_path, "proj-MIM-DT/s2.jsonl", resumed)
    a = agg(tmp_path)
    p = a["scopes"]["project"]
    assert p["n_calls"] == 3 and p["cache_read"] == 600 and p["n_sessions"] == 2
    assert a["dedup"]["duplicate_records_removed"] == 2


def test_foreign_project_and_non_claude_records_excluded(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [asst("2026-02-01T10:00:00Z", "r1", usage(1, 0, 0, 1), cwd=P + "/web/src")])
    write(tmp_path, "other/s9.jsonl", [
        asst("2026-02-01T10:00:00Z", "f1", usage(1000, 0, 0, 1000), cwd=FOREIGN, sid="s9"),
        asst("2026-02-01T10:00:00Z", "f2", usage(1000, 0, 0, 1000), cwd="/work/proj/MIM_DTX", sid="s9"),   # not the checkout
        asst("2026-02-01T10:00:00Z", "g1", usage(5, 0, 0, 5), cwd="/work/proj/MIM-DT-web", sid="s9"),      # variant checkout counts
        asst("2026-02-01T10:00:01Z", "x1", usage(0, 0, 0, 9), model="<synthetic>"),
        asst("2026-02-01T10:00:02Z", "x2", usage(0, 0, 0, 0)),
        {"type": "summary", "summary": "compacted", "cwd": P, "timestamp": "2026-02-01T10:00:03Z",
         "message": {"usage": usage(10**6, 0, 0, 10**6)}},
    ])
    a = agg(tmp_path)
    p = a["scopes"]["project"]
    assert p["n_calls"] == 2 and p["total"] == 12
    assert a["dedup"]["skipped_non_claude"] == 1


def test_missing_history_is_at_least_and_incomplete(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [asst("2026-03-01T10:00:00Z", "r1", usage(1, 0, 0, 1))])
    a = agg(tmp_path, project_start=T.parse_ts("2026-02-01T00:00:00Z"))
    c = a["coverage"]
    assert c["history_complete"] is False and c["complete"] is False and c["reason"] == "history_missing"
    assert "earlier usage is missing" in c["note"]["en"]
    block = T.docs_block(a)
    assert "at least 2 tokens" in block and "项目已核实累计：至少 2 tokens（历史记录不完整）" in block


def test_complete_history_and_unlogged_compaction(tmp_path):
    recs = [user("2026-02-01T09:00:00Z", "kickoff"), asst("2026-02-01T09:00:05Z", "r1", usage(1, 0, 0, 1))]
    write(tmp_path, "proj-MIM-DT/s1.jsonl", recs)
    a = agg(tmp_path, project_start=T.parse_ts("2026-02-01T09:30:00Z"))
    assert a["coverage"]["complete"] is True and a["coverage"]["reason"] is None
    assert "项目累计：2 tokens" in T.docs_block(a)
    comp = {"type": "system", "subtype": "compact_boundary", "uuid": "c1", "cwd": P, "timestamp": "2026-02-01T09:00:01Z"}
    write(tmp_path, "proj-MIM-DT/s1.jsonl", recs + [comp, comp])
    a = agg(tmp_path, project_start=T.parse_ts("2026-02-01T09:30:00Z"))
    assert a["coverage"]["unlogged_compactions"] == 1 and a["coverage"]["complete"] is False
    assert a["coverage"]["reason"] == "unlogged_compactions"


def test_no_records_never_reports_zero(tmp_path):
    write(tmp_path, "other/s9.jsonl", [asst("2026-02-01T10:00:00Z", "f1", usage(1, 0, 0, 1), cwd=FOREIGN)])
    a = agg(tmp_path)
    assert a["scopes"]["project"] is None and a["scopes"]["release"] is None and a["coverage"]["reason"] == "no_records"
    assert "No verifiable usage yet" in T.docs_block(a) and "暂无可核实用量" in T.docs_block(a)


def test_release_window_and_cutoff_boundaries(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [
        asst("2026-02-01T09:59:59.999Z", "before", usage(0, 0, 0, 1)),
        user("2026-02-01T10:00:00Z", f"prompt — {MARK} — go"),
        user("2026-02-01T11:00:00Z", f"again {MARK}"),                   # later mention does not move the start
        asst("2026-02-01T10:00:00Z", "at_start", usage(0, 0, 0, 10)),    # == start: included
        asst("2026-02-01T10:30:00Z", "mid", usage(0, 0, 0, 100)),
        asst("2026-02-01T12:00:00Z", "at_cut", usage(0, 0, 0, 1000)),    # == cutoff: included
        asst("2026-02-01T12:00:00.001Z", "after", usage(0, 0, 0, 10000)),
    ])
    a = agg(tmp_path, cutoff=T.parse_ts("2026-02-01T12:00:00Z"))
    assert a["release"]["window_start"] == "2026-02-01T10:00:00.000Z" and a["cutoff"] == "2026-02-01T12:00:00.000Z"
    assert a["scopes"]["release"]["total"] == 1110 and a["scopes"]["release"]["n_calls"] == 3
    assert a["scopes"]["project"]["total"] == 1111                      # release subtotal is included
    d = agg(tmp_path)                                                    # default cutoff = latest call
    assert d["cutoff"] == "2026-02-01T12:00:00.001Z" and d["scopes"]["project"]["total"] == 11111
    n = agg(tmp_path, marker="no such prompt")
    assert n["scopes"]["release"] is None and n["release"]["window_start"] is None


def test_deterministic_and_no_sensitive_content(tmp_path):
    write(tmp_path, "proj-MIM-DT/s1.jsonl", [user("2026-02-01T09:00:00Z", "secret prompt text"),
                                             asst("2026-02-01T09:00:05Z", "r1", usage(1, 2, 3, 4))])
    write(tmp_path, "proj-MIM-DT/s1/subagents/agent-q.jsonl", [asst("2026-02-01T09:01:00Z", "r2", usage(1, 2, 3, 4), side=True, agent="q")])
    out1, out2 = tmp_path / "a.json", tmp_path / "b.json"
    for o in (out1, out2):
        assert T.main(["--projects", str(tmp_path), "--out", str(o), "--project-start", "2026-01-01T00:00:00Z"]) == 0
    assert out1.read_bytes() == out2.read_bytes()
    s = out1.read_text(encoding="utf-8")
    for bad in ("secret prompt", str(tmp_path), "s1.jsonl", "agent-q", '"s1"', P):
        assert bad not in s


def test_write_docs_inserts_markers_under_title_then_replaces(tmp_path):
    log = tmp_path / "research_log.md"
    log.write_text("# Title line\n\nIntro.\n\n## E01 — first\n", encoding="utf-8")
    write(tmp_path, "t/proj-MIM-DT/s1.jsonl", [asst("2026-02-01T09:00:05Z", "r1", usage(1, 2, 3, 1234))])
    a = agg(tmp_path / "t")
    T.write_docs(a, log)
    lines = log.read_text(encoding="utf-8").split("\n")
    assert lines[0] == "# Title line" and lines[2] == T.START
    assert "1,240 tokens" in log.read_text(encoding="utf-8")
    T.write_docs(a, log)                                                  # idempotent: one block only
    txt = log.read_text(encoding="utf-8")
    assert txt.count(T.START) == 1 and txt.count(T.END) == 1 and "## E01 — first" in txt
