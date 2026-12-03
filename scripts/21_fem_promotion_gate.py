"""E25 promotion gate for the homepage pair (traj_m3/M3_uci_cycle vs M3_uci_cycle_passive; clip frame 42 = t 0.84 s).

For both arms, at every recorded frame (strict reader, src/mimdt/fem_runs.py): element J (min, element, #inverted, rest-volume fraction
J < 0.2), relative volume, tendon force, contact forces (ContactData sums), signed penetration of the VL surface into femur / VI, and the
integrator-step lowJ events (log) mapped to frames. Paired metric: per-frame all-vertex RMS between the active and passive surfaces after
a least-squares proper rigid alignment (Kabsch, det +1, no scale), femur frame. Admissibility rule and references: see
docs/fem_failure_investigation.md ("Homepage pair"). References (if present): dt 1 ms arms and h4 arms (diag_cycle_pair, conv_m3).
Output: results/fem_diag/promotion_gate.json
"""
import json, os, re, sys
from pathlib import Path
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[1]; W = Path(os.environ["MIMDT_WORK"])
sys.path.insert(0, str(ROOT / "src"))
from mimdt.fem_runs import read_completed_run  # noqa: E402

SURF = json.load(open(ROOT / "web/public/demo-data/deformation/vl_surface.json"))
TF = np.vstack([np.array(SURF["femur_ref_pose"]), [0, 0, 0, 1]]); TFI = np.linalg.inv(TF)
FRAME = 42


def kabsch_rms(A, B):
    ca, cb = A.mean(0), B.mean(0); H = (A - ca).T @ (B - cb); U, S, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T)); R = Vt.T @ np.diag([1, 1, d]) @ U.T
    return float(np.sqrt((np.linalg.norm((A - ca) @ R.T + cb - B, axis=1) ** 2).mean()) * 1e3)


class Mesh:
    def __init__(self, d):
        self.d = Path(d); self.V0 = np.loadtxt(self.d / "nodes.txt"); self.T = np.loadtxt(self.d / "elems.txt").astype(int)
        self.s2f = np.loadtxt(self.d / "surface_to_fem.txt").astype(int).ravel()
        DX = np.stack([self.V0[self.T[:, i]] - self.V0[self.T[:, 0]] for i in (1, 2, 3)], axis=2)
        self.DXI = np.linalg.inv(DX); self.vrest = np.abs(np.linalg.det(DX)) / 6

    def J(self, X):
        return np.linalg.det(np.stack([X[self.T[:, i]] - X[self.T[:, 0]] for i in (1, 2, 3)], axis=2) @ self.DXI)


def find_run(tag):
    for d in [W / "fem/vl_traj/traj_m3", W / "fem/vl_traj/conv_m3"] + sorted(x for pat in ("diag_cycle_pair*", "diag_h3_traj*", "diag_h3_retry*", "diag_cycle_ref*") for x in (W / "fem/diag_v4").glob(pat)):
        if (d / f"{tag}_log.txt").exists(): return d
    return None


def arm(tag, mesh, obs):
    d = find_run(tag)
    if d is None: return None
    r = read_completed_run(d, tag, len(mesh.V0), mesh_dir=mesh.d, rest_nodes=mesh.V0)
    log = (d / f"{tag}_log.txt").read_text(); low = [(float(re.search(r"t=([\d.]+)", l).group(1)), float(re.search(r"minJ=([-\d.eE]+)", l).group(1)))
                                                    for l in log.splitlines() if l.startswith("lowJ")]
    c = r.csv; tsim = c["t_sim_s"]; fr = []
    for i, X in enumerate(r.nodes):
        J = mesh.J(X); S = X[mesh.s2f]; pen = {k: float(max(o(S).max(), 0) * 1e3) for k, o in obs.items()}
        nearlow = [j for t, j in low if (i == 0 or t > tsim[max(i - 1, 0)] - 1e-9) and t <= tsim[min(i + 1, len(tsim) - 1)] + 1e-9]
        fr.append({"frame": i, "t_traj_s": float(c["t_traj_s"][i]), "knee_deg": float(c["knee_deg"][i]), "activation": float(c["activation"][i]),
                   "J_min": float(J.min()), "J_min_elem": int(J.argmin()), "n_inverted": int((J <= 0).sum()),
                   "bad_volfrac_J_lt_0.2": float(mesh.vrest[J < 0.2].sum() / mesh.vrest.sum()), "volume_rel": float(c["volume_rel"][i]),
                   "tendon_F_N": float(c["tendon_F_N"][i]),
                   "contact_VI_N": float(np.linalg.norm([c["contact_obst_Fx"][i], c["contact_obst_Fy"][i], c["contact_obst_Fz"][i]])),
                   "contact_femur_N": float(np.linalg.norm([c["contact_femur_Fx"][i], c["contact_femur_Fy"][i], c["contact_femur_Fz"][i]])),
                   "n_contact_VI": int(c["n_contact_obst"][i]), "n_contact_femur": int(c["n_contact_femur"][i]),
                   "penetration_mm": pen, "integrator_lowJ_within_1_frame": min(nearlow) if nearlow else None})
    return {"run": f"{d.name}/{tag}", "mesh": mesh.d.name, "warnings": r.warnings, "integrator_worst": r.marker, "frames": fr}, r


def admissible(f):
    return (f["J_min"] >= 0.2 and f["n_inverted"] == 0 and f["bad_volfrac_J_lt_0.2"] == 0 and max(f["penetration_mm"].values()) <= 2.0
            and f["integrator_lowJ_within_1_frame"] is None)


def to_femur(X): return X @ TFI[:3, :3].T + TFI[:3, 3]


if __name__ == "__main__":
    m6, m4 = Mesh(W / "fem/vl"), Mesh(W / "fem/vl_h4")
    meshes_o = {k: trimesh.load(W / f"fem/vl/{f}", process=False) for k, f in (("femur", "femur_ground.obj"), ("VI", "vi_ground.obj"))}
    obs = {k: (lambda P, m=m: trimesh.proximity.signed_distance(m, P)) for k, m in meshes_o.items()}
    A, rA = arm("M3_uci_cycle", m6, obs); P, rP = arm("M3_uci_cycle_passive", m6, obs)
    assert np.array_equal(rA.csv["t_traj_s"], rP.csv["t_traj_s"]) and np.array_equal(rA.csv["knee_deg"], rP.csv["knee_deg"])
    paired = [kabsch_rms(to_femur(rA.nodes[i][m6.s2f]), to_femur(rP.nodes[i][m6.s2f])) for i in range(len(rA.nodes))]
    adm = [admissible(a) and admissible(p) for a, p in zip(A["frames"], P["frames"])]
    best = int(np.argmax([r if ok else -1 for r, ok in zip(paired, adm)])) if any(adm) else None
    out = {"definition": __doc__.strip(), "rule": "admissible = both arms: J_min >= 0.2, 0 inverted, bad volume fraction 0, penetration <= 2 mm, "
           "no integrator lowJ (< 0.15) within +-1 frame", "active": {k: v for k, v in A.items() if k != "frames"},
           "passive": {k: v for k, v in P.items() if k != "frames"},
           "frame42": {"active": A["frames"][FRAME], "passive": P["frames"][FRAME], "paired_rms_mm": paired[FRAME], "admissible": adm[FRAME]},
           "peak_paired": {"frame": int(np.argmax(paired)), "rms_mm": float(max(paired)), "t": A["frames"][int(np.argmax(paired))]["t_traj_s"]},
           "representative_frame_by_rule": None if best is None else {"frame": best, "rms_mm": paired[best], "t": A["frames"][best]["t_traj_s"],
                                                                     "knee_deg": A["frames"][best]["knee_deg"], "activation": A["frames"][best]["activation"]},
           "n_admissible_frames": int(sum(adm)), "inadmissible_frames": [i for i, ok in enumerate(adm) if not ok],
           "whole_trajectory": {arm_: {"J_min": min(f["J_min"] for f in X["frames"]), "J_min_frame": int(np.argmin([f["J_min"] for f in X["frames"]])),
                                       "inverted_max": max(f["n_inverted"] for f in X["frames"]), "bad_volfrac_max": max(f["bad_volfrac_J_lt_0.2"] for f in X["frames"]),
                                       "penetration_max_mm": {k: max(f["penetration_mm"][k] for f in X["frames"]) for k in ("femur", "VI")},
                                       "contact_VI_N_max": max(f["contact_VI_N"] for f in X["frames"]), "tendon_F_N_range": [min(f["tendon_F_N"] for f in X["frames"]), max(f["tendon_F_N"] for f in X["frames"])]}
                                for arm_, X in (("active", A), ("passive", P))},
           "paired_rms_mm": paired, "frames_active": A["frames"], "frames_passive": P["frames"]}
    # references: dt 1 ms and h4 (each arm vs its h6 / 2 ms run; paired metric on the h4 pair)
    refs = {}
    for name, tag, mesh, base in (("active_dt1ms", "M3_uci_cycle_dt1ms", m6, rA), ("passive_dt1ms", "G_cycle_passive_dt1ms", m6, rP),
                                  ("active_h4", "G_cycle_active_h4", m4, rA), ("passive_h4", "G_cycle_passive_h4", m4, rP),
                                  ("active_rerun", "G_cycle_active_ref", m6, rA), ("passive_rerun", "G_cycle_passive_ref", m6, rP)):
        d = find_run(tag)
        if d is None: refs[name] = "missing"; continue
        try:
            rr = read_completed_run(d, tag, len(mesh.V0), mesh_dir=mesh.d, rest_nodes=mesh.V0)
        except Exception as e:
            refs[name] = f"rejected: {e}"; continue
        if len(rr.nodes) != len(base.nodes) or not np.allclose(rr.csv["t_traj_s"], base.csv["t_traj_s"], atol=1e-6):
            refs[name] = "rejected: frames/time differ"; continue
        dd = np.linalg.norm(rr.nodes[:, mesh.s2f] - base.nodes[:, m6.s2f], axis=2) * 1e3; rms = np.sqrt((dd ** 2).mean(1))
        refs[name] = {"run": f"{d.name}/{tag}", "surface_rms_mm_max": float(rms.max()), "surface_rms_mm_frame42": float(rms[FRAME]),
                      "surface_rms_mm_median": float(np.median(rms)), "tendon_rel_diff_max": float(np.max(np.abs(rr.csv["tendon_F_N"] - base.csv["tendon_F_N"]) / np.maximum(base.csv["tendon_F_N"], 1))),
                      "J_min_frames": float(min(m.J(x).min() for m, x in [(mesh, x) for x in rr.nodes]))}
        refs[name + "_obj"] = rr
    if isinstance(refs.get("active_rerun"), dict) and isinstance(refs.get("passive_rerun"), dict):
        ar, pr_ = refs["active_rerun_obj"], refs["passive_rerun_obj"]
        refs["paired_rms_rerun"] = {"frame42_mm": kabsch_rms(to_femur(ar.nodes[FRAME][m6.s2f]), to_femur(pr_.nodes[FRAME][m6.s2f]))}
    if isinstance(refs.get("active_h4"), dict) and isinstance(refs.get("passive_h4"), dict):
        a4, p4 = refs.pop("active_h4_obj"), refs.pop("passive_h4_obj")
        p4r = [kabsch_rms(to_femur(a4.nodes[i][m4.s2f]), to_femur(p4.nodes[i][m4.s2f])) for i in range(len(a4.nodes))]
        refs["paired_rms_h4"] = {"frame42_mm": p4r[FRAME], "peak_mm": float(max(p4r)), "peak_frame": int(np.argmax(p4r)),
                                 "max_abs_change_vs_h6_mm": float(np.max(np.abs(np.array(p4r) - np.array(paired))))}
    for k in [k for k in refs if k.endswith("_obj")]: refs.pop(k)
    # h4 pair evaluated with the same admissibility rule; h3 arms (if present) as the finest-mesh reference for h4 and h6
    if find_run("G_cycle_active_h4") and find_run("G_cycle_passive_h4"):
        A4, rA4 = arm("G_cycle_active_h4", m4, obs); P4, rP4 = arm("G_cycle_passive_h4", m4, obs)
        pr4 = [kabsch_rms(to_femur(rA4.nodes[i][m4.s2f]), to_femur(rP4.nodes[i][m4.s2f])) for i in range(len(rA4.nodes))]
        adm4 = [admissible(a) and admissible(p) for a, p in zip(A4["frames"], P4["frames"])]
        b4 = int(np.argmax([r if ok else -1 for r, ok in zip(pr4, adm4)])) if any(adm4) else None
        out["h4_pair"] = {"frame42": {"active": A4["frames"][FRAME], "passive": P4["frames"][FRAME], "paired_rms_mm": pr4[FRAME], "admissible": adm4[FRAME]},
                          "n_admissible_frames": int(sum(adm4)), "inadmissible_frames": [i for i, ok in enumerate(adm4) if not ok],
                          "representative_frame_by_rule": None if b4 is None else {"frame": b4, "rms_mm": pr4[b4]},
                          "whole_trajectory_J_min": {"active": min(f["J_min"] for f in A4["frames"]), "passive": min(f["J_min"] for f in P4["frames"])},
                          "penetration_max_mm": {"active": max(max(f["penetration_mm"].values()) for f in A4["frames"]), "passive": max(max(f["penetration_mm"].values()) for f in P4["frames"])},
                          "paired_rms_mm": pr4}
        if find_run("G_cycle_active_h3"):
            m3 = Mesh(W / "fem/vl_h3"); notes = []
            try:
                a3 = read_completed_run(find_run("G_cycle_active_h3"), "G_cycle_active_h3", len(m3.V0), mesh_dir=m3.d, rest_nodes=m3.V0)
                p3 = None
                for pt in ("G_cycle_passive_h3", "G_cycle_passive_h3_dt1ms"):       # pre-registered single retry (dt 1 ms)
                    if not find_run(pt): continue
                    try:
                        p3 = read_completed_run(find_run(pt), pt, len(m3.V0), mesh_dir=m3.d, rest_nodes=m3.V0); notes.append(f"passive reference: {pt}"); break
                    except Exception as e:
                        notes.append(f"{pt} rejected: {e}")
                arm_rms = lambda X, mx, Y, my: np.sqrt((np.linalg.norm(X.nodes[:, mx.s2f] - Y.nodes[:, my.s2f], axis=2) ** 2 * 1e6).mean(1))
                act = {"active_surface_rms_h4_vs_h3_max_mm": float(arm_rms(rA4, m4, a3, m3).max()), "active_surface_rms_h6_vs_h3_max_mm": float(arm_rms(rA, m6, a3, m3).max()),
                       "active_surface_rms_h4_vs_h3_frame42_mm": float(arm_rms(rA4, m4, a3, m3)[FRAME]), "active_surface_rms_h6_vs_h3_frame42_mm": float(arm_rms(rA, m6, a3, m3)[FRAME]),
                       "active_tendon_rel_diff_h4_vs_h3_max": float(np.max(np.abs(rA4.csv["tendon_F_N"] - a3.csv["tendon_F_N"]) / a3.csv["tendon_F_N"])),
                       "active_h3_J_min_frames": float(min(m3.J(x).min() for x in a3.nodes)), "active_h3_integrator_worst": a3.marker}
                if p3 is None:
                    out["h3_reference"] = {"notes": notes, "paired": "unavailable (no accepted passive h3 run)", **act}; raise StopIteration
                pr3 = [kabsch_rms(to_femur(a3.nodes[i][m3.s2f]), to_femur(p3.nodes[i][m3.s2f])) for i in range(len(a3.nodes))]
                out["h3_reference"] = {"notes": notes, **act, "paired_rms_frame42_mm": pr3[FRAME], "paired_rms_peak_mm": float(max(pr3)), "paired_peak_frame": int(np.argmax(pr3)),
                                       "paired_change_h4_vs_h3_max_mm": float(np.max(np.abs(np.array(pr4) - pr3))),
                                       "paired_change_h6_vs_h3_max_mm": float(np.max(np.abs(np.array(paired) - pr3))),
                                       "active_surface_rms_h4_vs_h3_max_mm": float(arm_rms(rA4, m4, a3, m3).max()), "active_surface_rms_h6_vs_h3_max_mm": float(arm_rms(rA, m6, a3, m3).max()),
                                       "passive_surface_rms_h4_vs_h3_max_mm": float(arm_rms(rP4, m4, p3, m3).max()), "passive_surface_rms_h6_vs_h3_max_mm": float(arm_rms(rP, m6, p3, m3).max()),
                                       "active_surface_rms_h4_vs_h3_frame42_mm": float(arm_rms(rA4, m4, a3, m3)[FRAME]), "passive_surface_rms_h4_vs_h3_frame42_mm": float(arm_rms(rP4, m4, p3, m3)[FRAME]),
                                       "tendon_rel_diff_h4_vs_h3_max": {"active": float(np.max(np.abs(rA4.csv["tendon_F_N"] - a3.csv["tendon_F_N"]) / a3.csv["tendon_F_N"])),
                                                                         "passive": float(np.max(np.abs(rP4.csv["tendon_F_N"] - p3.csv["tendon_F_N"]) / p3.csv["tendon_F_N"]))}}
            except StopIteration:
                pass
            except Exception as e:
                out["h3_reference"] = f"rejected: {e}"
    out["references"] = refs
    dst = ROOT / "results/fem_diag/promotion_gate.json"; dst.write_text(json.dumps(out, indent=1).replace(str(W), "$MIMDT_WORK"))
    print(json.dumps({k: out.get(k) for k in ("frame42", "peak_paired", "representative_frame_by_rule", "n_admissible_frames", "whole_trajectory", "references", "h3_reference")}, indent=1))
    if "h4_pair" in out: print("h4 pair:", json.dumps({k: v for k, v in out["h4_pair"].items() if k != "paired_rms_mm"}, indent=1))
    print("inadmissible frames:", out["inadmissible_frames"])
