"""P8 — FEM boundary inputs: patella displacement trajectory D(k) (ground frame) from OpenSim FK, and a
decimated femur surface (ground frame) for the optional contact variant.
D(k) = Tf_ref · P(k) · P_ref^-1 · Tf_ref^-1 maps patella-fixed points from the MRI pose to knee angle k
with the femur held at its MRI pose (femur-fixed simulation frame)."""
import json, os
from pathlib import Path
import numpy as np
from mimdt import ROOT
from mimdt import meshing as M

WF = Path(os.environ["MIMDT_WORK"]) / "fem" / "vl"
M_LPS2G = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)
T34 = lambda a: np.vstack([np.asarray(a, float).reshape(3, 4), [0, 0, 0, 1]])
sw = json.load(open(ROOT / "results/motion/knee_sweep.json"))
Tf = T34(sw["reference_pose_bodies"]["femur_r"]); Tp = T34(sw["reference_pose_bodies"]["patella_r"])
from mimdt.boundary import line_of_action_transform, insertion_in_patella
reg = json.load(open(ROOT / "results/personalization/registration.json"))
o = np.array(reg["bodies"]["pelvis"]["T_body_m_to_LPS_mm"])[:3, 3]
warped = json.load(open(ROOT / "results/personalization/warped_muscle_points.json"))["path_points"]
p_loc = insertion_in_patella(warped, o, M_LPS2G, Tf, Tp)
z = np.load(WF / "vl_sim.npz")
Tfi = np.linalg.inv(Tf)
c_prox = (Tfi @ np.r_[z["surf_V_g"][z["prox_surf"]].mean(0), 1.0])[:3]
Pref = Tfi @ Tp
p0 = (Pref @ np.r_[p_loc, 1])[:3]
rows = []
with open(WF / "patella_motion.txt", "w") as f:
    for k, P in zip(sw["knee_deg"], sw["patella_in_femur"]):
        pt = (T34(P) @ np.r_[p_loc, 1])[:3]
        A = line_of_action_transform(c_prox, p0, pt)           # femur frame
        D = Tf @ A @ Tfi                                         # ground frame, femur fixed at MRI pose
        rows.append({"knee_deg": k, "insertion_disp_mm": float(np.linalg.norm(pt - p0) * 1000),
                     "line_of_action_ratio": float(np.linalg.norm(pt - c_prox) / np.linalg.norm(p0 - c_prox))})
        f.write(f"{k:.3f} " + " ".join(f"{x:.9f}" for x in D[:3, :].ravel()) + "\n")
json.dump({"insertion_point": "vaslat_r-P3 (TPS-personalized, patella-fixed)", "c_prox_femur_frame_m": c_prox.tolist(),
           "rows": rows}, open(ROOT / "results/deformation/distal_boundary_trajectory.json", "w"), indent=1)
print("line-of-action ratio at max knee:", rows[-1])
fem = M.read_vtp(Path(os.environ["MIMDT_WORK"]) / "meshes/reference/femur.vtp", triangulate=False)
dec = M.decimate(fem, 1 - 6000 / fem.GetNumberOfPolys())
V, F = M.poly_arrays(dec); Vg = (V - o) @ M_LPS2G.T / 1000.0
with open(WF / "femur_ground.obj", "w") as f:
    f.writelines(f"v {x:.7f} {y:.7f} {z:.7f}\n" for x, y, z in Vg)
    f.writelines(f"f {a+1} {b+1} {c+1}\n" for a, b, c in F)
print("wrote", WF / "patella_motion.txt", len(sw["knee_deg"]), "rows; femur faces", len(F))
