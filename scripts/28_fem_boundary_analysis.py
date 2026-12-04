"""E30 analysis — deformable VI and distributed distal attachment (pre-registered: docs/fem_boundary_investigation.md).

Reads only runs accepted by the strict reader (src/mimdt/fem_runs.py). For every cycle pair (C, DA, DVI, DVIDA; DVIDA_coact active vs
DVIDA passive as a sensitivity) it applies the unchanged E25 frame metrics and admissibility rule (scripts/21_fem_promotion_gate.py);
for deformable-VI runs the VL penetration is measured into the DEFORMED VI surface of the same frame. Evaluates H0-H4 against the
thresholds fixed before the runs. Output: results/fem_boundary/boundary_results.json
"""
import importlib.util, json, os, re, sys
from collections import deque
from pathlib import Path
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"]); BV = W / "fem/boundary_v5"; BI = BV / "inputs"
sys.path.insert(0, str(ROOT / "src"))
from mimdt.fem_runs import read_completed_run, RunError  # noqa: E402
spec = importlib.util.spec_from_file_location("gate", ROOT / "scripts/21_fem_promotion_gate.py"); G = importlib.util.module_from_spec(spec); spec.loader.exec_module(G)
FRAME, ANCHOR, BAND = 42, 16.487, 3.0
m6 = G.Mesh(W / "fem/vl")
FEMUR = trimesh.load(W / "fem/vl/femur_ground.obj", process=False); VIR = trimesh.load(W / "fem/vl/vi_ground.obj", process=False)
VI_S2F = np.loadtxt(BI / "vi/surface_to_fem.txt").astype(int).ravel(); VI_F = np.loadtxt(BI / "vi/surface_tris.txt").astype(int)
VI_ORIG = set(np.loadtxt(BI / "vi/orig_nodes.txt").astype(int).ravel().tolist()); VI_REST = np.loadtxt(BI / "vi/nodes.txt"); VI_N = len(VI_REST)
sd = trimesh.proximity.signed_distance


def run_dirs():
    """tag -> directory of its accepted attempt (retry matrices after the main one; smoke never used)."""
    out = {}
    for d in sorted(BV.glob("boundary_v5*")):
        if "smoke" in d.name or not (d / "runs_index.txt").exists(): continue
        for l in (d / "runs_index.txt").read_text().splitlines():
            p = l.split()
            if len(p) > 1 and p[1] == "COMPLETED": out[p[0].replace("_retry_dt1ms", "")] = (d, p[0])
    return out


def status_all():
    rows = []
    for d in sorted(BV.glob("boundary_v5*")):
        if "smoke" in d.name or not (d / "runs_index.txt").exists(): continue
        for l in (d / "runs_index.txt").read_text().splitlines():
            p = l.split(); msg = re.sub(r"args=\[.*?\]", "", l).split(None, 4)
            rows.append({"matrix": d.name, "tag": p[0], "status": p[1], "wall_s": int(re.search(r"wall_s=(\d+)", l).group(1)),
                         "message": (msg[4] if len(msg) > 4 else "").strip()[:200]})
    return rows


def arm(d, tag):
    r = read_completed_run(d, tag, len(m6.V0), mesh_dir=m6.d, rest_nodes=m6.V0)
    deform = (d / f"{tag}_vi_nodes.f32").exists()
    XV = np.fromfile(d / f"{tag}_vi_nodes.f32", dtype="<f4").reshape(r.n_frames, VI_N, 3).astype(float) if deform else None
    vic = np.genfromtxt(d / f"{tag}_vi.csv", delimiter=",", names=True) if deform else None
    log = (d / f"{tag}_log.txt").read_text()
    low = [(float(re.search(r"t=([\d.]+)", l).group(1)), float(re.search(r"minJ=([-\d.eE]+)", l).group(1))) for l in log.splitlines() if l.startswith("lowJ")]
    c = r.csv; tsim = c["t_sim_s"]; fr = []
    mdir = re.search(r"E30 vi=deformable dir=(\S+)", log); vdir = mdir.group(1) if mdir else "vi"
    orig = set(np.loadtxt(BI / vdir / "orig_nodes.txt").astype(int).ravel().tolist()) if deform else VI_ORIG
    free_vi = np.array([i for i in VI_S2F if i not in orig])
    for i, X in enumerate(r.nodes):
        J = m6.J(X); S = X[m6.s2f]
        vi_mesh = trimesh.Trimesh(XV[i][VI_S2F], VI_F, process=False) if deform else VIR
        pen = {"femur": float(max(sd(FEMUR, S).max(), 0) * 1e3), "VI": float(max(sd(vi_mesh, S).max(), 0) * 1e3)}
        pen_vec = sd(vi_mesh, S) * 1e3
        nearlow = [j for t, j in low if (i == 0 or t > tsim[max(i - 1, 0)] - 1e-9) and t <= tsim[min(i + 1, len(tsim) - 1)] + 1e-9]
        f = {"frame": i, "t_traj_s": float(c["t_traj_s"][i]), "knee_deg": float(c["knee_deg"][i]), "activation": float(c["activation"][i]),
             "J_min": float(J.min()), "J_min_elem": int(J.argmin()), "n_inverted": int((J <= 0).sum()),
             "bad_volfrac_J_lt_0.2": float(m6.vrest[J < 0.2].sum() / m6.vrest.sum()), "tendon_F_N": float(c["tendon_F_N"][i]),
             "contact_VI_N": float(np.linalg.norm([c["contact_obst_Fx"][i], c["contact_obst_Fy"][i], c["contact_obst_Fz"][i]])),
             "penetration_mm": pen, "n_vl_vertices_in_VI_gt_2mm": int((pen_vec > 2).sum()), "integrator_lowJ_within_1_frame": min(nearlow) if nearlow else None}
        if deform:
            f["vi"] = {"J_min": float(vic["vi_min_detF"][i]), "tendon_F_N": float(vic["vi_tendon_F_N"][i]), "contact_femur_N": float(vic["vi_contact_femur_N"][i]),
                       "max_disp_mm": float(np.linalg.norm(XV[i] - VI_REST, axis=1).max() * 1e3),
                       "free_surface_into_femur_mm": float(max(sd(FEMUR, XV[i][free_vi]).max(), 0) * 1e3)}
        fr.append(f)
    mv = re.search(r"E30 viWorstMinJ=([-\d.eE]+) viElem=(-?\d+) at t=([\d.]+)", log)
    viw = {"J": float(mv.group(1)), "elem": int(mv.group(2)), "t": float(mv.group(3))} if mv else None
    return {"run": f"{d.name}/{tag}", "integrator_worst": r.marker, "vi_integrator_worst": viw, "deformable_vi": deform, "vi_dir": vdir if deform else None, "frames": fr}, r


def rings_from(nodes, T, n):
    adj = [set() for _ in range(n)]
    for t in T:
        for a in t: adj[a].update(t)
    dist = np.full(n, 10 ** 6); q = deque()
    for s in nodes: dist[s] = 0; q.append(s)
    while q:
        u = q.popleft()
        for v in adj[u]:
            if dist[v] > dist[u] + 1: dist[v] = dist[u] + 1; q.append(v)
    return dist


DIST_NODES = np.loadtxt(W / "fem/vl/dist_nodes.txt").astype(int).ravel()
NODE_RING = rings_from(DIST_NODES, m6.T, len(m6.V0)); elem_ring = lambda e: int(NODE_RING[m6.T[e]].min())


def pair(dirs, ta, tp, label):
    if ta not in dirs or tp not in dirs: return {"label": label, "status": "missing", "active": ta in dirs, "passive": tp in dirs}
    A, rA = arm(*dirs[ta]); P, rP = arm(*dirs[tp])
    assert np.array_equal(rA.csv["t_traj_s"], rP.csv["t_traj_s"]) and np.array_equal(rA.csv["knee_deg"], rP.csv["knee_deg"])
    paired = [G.kabsch_rms(G.to_femur(rA.nodes[i][m6.s2f]), G.to_femur(rP.nodes[i][m6.s2f])) for i in range(len(rA.nodes))]
    adm = [G.admissible(a) and G.admissible(p) for a, p in zip(A["frames"], P["frames"])]
    best = int(np.argmax([x if ok else -1 for x, ok in zip(paired, adm)])) if any(adm) else None
    low = {k: min(X["frames"], key=lambda f: f["J_min"]) for k, X in (("active", A), ("passive", P))}
    return {"label": label, "runs": {"active": A["run"], "passive": P["run"]}, "integrator_worst": {"active": A["integrator_worst"], "passive": P["integrator_worst"]},
            "vi_integrator_worst": {"active": A["vi_integrator_worst"], "passive": P["vi_integrator_worst"]},
            "frame42": {"paired_rms_mm": paired[FRAME], "admissible": adm[FRAME], "active": A["frames"][FRAME], "passive": P["frames"][FRAME]},
            "peak": {"frame": int(np.argmax(paired)), "rms_mm": float(max(paired))},
            "representative_frame_by_rule": None if best is None else {"frame": best, "rms_mm": paired[best]},
            "n_admissible_frames": int(sum(adm)), "inadmissible_frames": [i for i, ok in enumerate(adm) if not ok],
            "lowest_recorded_J": {k: {"J": f["J_min"], "elem": f["J_min_elem"], "frame": f["frame"], "elem_ring_to_distal": elem_ring(f["J_min_elem"])} for k, f in low.items()},
            "max_penetration_mm": {k: max(max(f["penetration_mm"].values()) for f in X["frames"]) for k, X in (("active", A), ("passive", P))},
            "tendon_F_N_range": {k: [min(f["tendon_F_N"] for f in X["frames"]), max(f["tendon_F_N"] for f in X["frames"])] for k, X in (("active", A), ("passive", P))},
            "vi": {k: {"J_min": min(f["vi"]["J_min"] for f in X["frames"]), "max_disp_mm": max(f["vi"]["max_disp_mm"] for f in X["frames"]),
                       "tendon_F_N_max": max(f["vi"]["tendon_F_N"] for f in X["frames"]), "free_surface_into_femur_mm_max": max(f["vi"]["free_surface_into_femur_mm"] for f in X["frames"])}
                   for k, X in (("active", A), ("passive", P)) if X["deformable_vi"]},
            "paired_rms_mm": paired}, rA, rP


def single(dirs, tag):
    if tag not in dirs: return None
    X, r = arm(*dirs[tag]); fr = X["frames"]; low = min(fr, key=lambda f: f["J_min"])
    pv = np.array([f["penetration_mm"]["VI"] for f in fr])
    return {"run": X["run"], "integrator_worst": X["integrator_worst"], "vi_integrator_worst": X["vi_integrator_worst"], "integrator_worst_elem_ring_to_distal": elem_ring(X["integrator_worst"]["elem"]),
            "lowest_recorded_J": {"J": low["J_min"], "elem": low["J_min_elem"], "frame": low["frame"], "elem_ring_to_distal": elem_ring(low["J_min_elem"])},
            "final": {k: fr[-1][k] for k in ("knee_deg", "activation", "tendon_F_N", "contact_VI_N", "penetration_mm")} | ({"vi": fr[-1]["vi"]} if X["deformable_vi"] else {}),
            "penetration_VI_mm": {"max": float(pv.max()), "n_frames_gt_2mm": int((pv > 2).sum()), "n_frames": len(fr), "frac_le_2mm": float((pv <= 2).mean())},
            "tendon_F_N_range": [min(f["tendon_F_N"] for f in fr), max(f["tendon_F_N"] for f in fr)], "n_frames": len(fr)}


def main():
    dirs = run_dirs(); out = {"definition": __doc__.strip(), "inputs": json.load(open(ROOT / "results/fem_boundary/inputs.json"))["vi_tet_mesh"],
                              "status": status_all(), "pairs": {}, "single": {}}
    dep = {"active": read_completed_run(W / "fem/vl_traj/traj_m3", "M3_uci_cycle", len(m6.V0), mesh_dir=m6.d, rest_nodes=m6.V0),
           "passive": read_completed_run(W / "fem/vl_traj/traj_m3", "M3_uci_cycle_passive", len(m6.V0), mesh_dir=m6.d, rest_nodes=m6.V0)}
    objs = {}
    for lab, ta, tp in (("C", "C_cycle_active", "C_cycle_passive"), ("DA", "DA_cycle_active", "DA_cycle_passive"), ("DVI", "DVI_cycle_active", "DVI_cycle_passive"),
                        ("DVIDA", "DVIDA_cycle_active", "DVIDA_cycle_passive"), ("DVIDA_coactVI", "DVIDA_coact_cycle_active", "DVIDA_cycle_passive"),
                        ("DVI_r1", "R1_DVI_cycle_active", "R1_DVI_cycle_passive"), ("DVIDA_r1", "R1_DVIDA_cycle_active", "R1_DVIDA_cycle_passive"),
                        ("DVIDA_r1_coactVI", "R1_DVIDA_coact_cycle_active", "R1_DVIDA_cycle_passive")):
        res = pair(dirs, ta, tp, lab)
        if isinstance(res, tuple): out["pairs"][lab], objs[lab + "_a"], objs[lab + "_p"] = res
        else: out["pairs"][lab] = res
    for tag in ("DA_full", "DVIDA_full", "DA_st_k25_a0.0", "DVI_st_k25_a0.0", "DVIDA_st_k25_a0.0", "DVI_opencap_passive", "DVIDA_opencap_passive",
                "R1_DVIDA_full", "R1_DVI_st_k25_a0.0", "R1_DVIDA_st_k25_a0.0", "R1_DVI_opencap_passive", "R1_DVIDA_opencap_passive"):
        out["single"][tag] = single(dirs, tag)
    # references (M3, E25)
    ref = {"M3_full_integrator_worst": {"J": 0.035, "elem": 8740, "elem_ring_to_distal": elem_ring(8740)}, "M3_st_k25_tendon_N": 167.9, "M3_st_k25_noVI_tendon_N": 13.6,
           "M3_opencap_terminal_VI_contact_N": 965.0, "M3_opencap_VI_penetration_max_mm": 4.87}
    out["references_M3"] = ref
    # surface change of each arm vs the C arm (same frame), and vs the deployed run
    sc = {}
    for lab in ("C", "DA", "DVI", "DVIDA", "DVIDA_coactVI", "DVI_r1", "DVIDA_r1", "DVIDA_r1_coactVI"):
        if lab + "_a" not in objs: continue
        for armk, key in (("active", "_a"), ("passive", "_p")):
            X = objs[lab + key].nodes[:, m6.s2f]
            for refn, R in (("deployed", dep[armk].nodes[:, m6.s2f]), ("C", objs["C" + key].nodes[:, m6.s2f] if "C" + key in objs else None)):
                if R is None or len(R) != len(X): continue
                rms = np.sqrt((np.linalg.norm(X - R, axis=2) ** 2).mean(1)) * 1e3
                sc[f"{lab}_{armk}_vs_{refn}"] = {"frame42_mm": float(rms[FRAME]), "max_mm": float(rms.max()), "median_mm": float(np.median(rms))}
    out["surface_rms_between_models"] = sc
    # ---- hypotheses (thresholds fixed in docs/fem_boundary_investigation.md) ----
    H = {}; P = out["pairs"]; S = out["single"]
    if "frame42" in P.get("C", {}):
        H["H0"] = {"paired_frame42_mm": P["C"]["frame42"]["paired_rms_mm"], "arm_rms_vs_deployed_frame42_mm": [sc["C_active_vs_deployed"]["frame42_mm"], sc["C_passive_vs_deployed"]["frame42_mm"]]}
        H["H0"]["supported"] = bool(abs(H["H0"]["paired_frame42_mm"] - ANCHOR) <= 0.25 and max(H["H0"]["arm_rms_vs_deployed_frame42_mm"]) <= 0.25)
    if S.get("DA_full"): H["H1a"] = {"DA_full_integrator_worst_J": S["DA_full"]["integrator_worst"]["worst_min_detF"], "supported": S["DA_full"]["integrator_worst"]["worst_min_detF"] >= 0.15}
    else: H["H1a"] = {"supported": None, "note": "DA_full not accepted"}
    def vi_set(sfx, pre):                                              # sfx "" (pre-registered VI) or "_r1" (Amendment 2); pre "" or "R1_"
        h = {}; loc = {}
        for lab in ("DA", "DVIDA" + sfx):
            if "lowest_recorded_J" in P.get(lab, {}):
                for k, v in P[lab]["lowest_recorded_J"].items(): loc[f"{lab}_cycle_{k}"] = v
        for tag in ("DA_full", pre + "DVIDA_full", "DA_st_k25_a0.0", pre + "DVIDA_st_k25_a0.0", pre + "DVIDA_opencap_passive"):
            if S.get(tag): loc[tag] = S[tag]["lowest_recorded_J"]
        ev = {k: v for k, v in loc.items() if v["J"] < 0.5}                   # Amendment 1: only runs with a low-J event (J < 0.5)
        h["H1b"] = {"lowest_J_locations": loc, "low_J_events": ev, "supported": all(v["elem_ring_to_distal"] > 2 for v in ev.values()),
                    "M3_reference_elem8740_ring": elem_ring(8740)}
        st = S.get(pre + "DVI_st_k25_a0.0")
        h["H2"] = {"DVI_final_tendon_N": st["final"]["tendon_F_N"], "VI_insertion_force_N": st["final"]["vi"]["tendon_F_N"], "supported": st["final"]["tendon_F_N"] < 0.5 * 167.9} if st \
            else {"supported": None, "note": pre + "DVI_st_k25_a0.0 not accepted"}
        o = S.get(pre + "DVI_opencap_passive")
        h["H3"] = {"penetration": o["penetration_VI_mm"], "terminal_VI_contact_N": o["final"]["contact_VI_N"],
                   "supported": o["penetration_VI_mm"]["frac_le_2mm"] >= 0.95 and o["final"]["contact_VI_N"] < 0.5 * 965.0} if o \
            else {"supported": False, "note": pre + "DVI_opencap_passive not accepted (completion is part of H3)"}
        labs = ("DA", "DVI" + sfx, "DVIDA" + sfx)
        h4 = {lab: {"frame42_mm": P[lab]["frame42"]["paired_rms_mm"], "peak_mm": P[lab]["peak"]["rms_mm"], "peak_frame": P[lab]["peak"]["frame"]} for lab in labs if "frame42" in P.get(lab, {})}
        h["H4"] = {"band_mm": [16.5 - BAND, 16.5 + BAND], "variants": h4, "missing": [l for l in labs if l not in h4],
                   "supported": (len(h4) == 3 and all(abs(v["frame42_mm"] - 16.5) <= BAND and abs(v["peak_mm"] - 16.5) <= BAND for v in h4.values())) if len(h4) == 3 else None,
                   "range_frame42_mm": [min(v["frame42_mm"] for v in h4.values()), max(v["frame42_mm"] for v in h4.values())] if h4 else None}
        return h
    H["preregistered_VI"] = vi_set("", ""); H["revision_r1_VI"] = vi_set("_r1", "R1_")
    H["G"] = {lab: {"frame42_admissible": P[lab]["frame42"]["admissible"], "n_admissible_frames": P[lab]["n_admissible_frames"],
                    "representative_frame_by_rule": P[lab]["representative_frame_by_rule"]} for lab in P if "frame42" in P[lab]}
    out["hypotheses"] = H
    dst = ROOT / "results/fem_boundary/boundary_results.json"; dst.write_text(json.dumps(out, indent=1).replace(str(W), "$MIMDT_WORK"))
    print(json.dumps({"status": [(r["tag"], r["status"], r["wall_s"]) for r in out["status"]], "hypotheses": H, "surface_rms": sc}, indent=1))


if __name__ == "__main__":
    main()
