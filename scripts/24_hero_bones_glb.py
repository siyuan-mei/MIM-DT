"""Compact bones-only GLB for the interactive hero (V4 perf): the reference.glb bone meshes, unchanged vertices and names,
without the 50+ muscle/tendon/ligament meshes (those load lazily only when 'other muscles' is switched on).
Run (imaging-v2): python scripts/24_hero_bones_glb.py  ->  web/public/demo-data/anatomy/bones_hero.glb"""
import json
from pathlib import Path
import numpy as np, trimesh
ROOT = Path(__file__).resolve().parents[1]; D = ROOT / "web/public/demo-data/anatomy"
meta = json.load(open(D / "anatomy.json")); bones = [s["id"] for s in meta["structures"] if s["tissue"] == "bone"]
src = trimesh.load(D / "reference.glb"); out = trimesh.Scene()
for n in src.graph.nodes_geometry:
    T, g = src.graph[n]
    if n in bones:
        m = src.geometry[g].copy(); out.add_geometry(m, node_name=n, geom_name=n, transform=T)   # keep the body-pose node transform
out.export(D / "bones_hero.glb")
chk = trimesh.load(D / "bones_hero.glb")
for n in chk.graph.nodes_geometry:
    a, b = chk.geometry[chk.graph[n][1]], src.geometry[src.graph[n][1]]
    assert np.allclose(a.vertices, b.vertices, atol=1e-7) and (a.faces == b.faces).all() and np.allclose(chk.graph[n][0], src.graph[n][0], atol=1e-7), n
print("bones", sorted(chk.graph.nodes_geometry), (D / "bones_hero.glb").stat().st_size, "bytes vs", (D / "reference.glb").stat().st_size)
