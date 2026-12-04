"""V4/V5: write the numbers of the paired figure (V5: Figure 2) into the STATIC homepage HTML (first paint without JS) from the same templates the
script fills at runtime (web/src/locales/home.ts EN) and the same derived result (figure1/figure1.json).
A unit test (web/tests/unit/home.test.ts) fails if the static text and the runtime text ever diverge."""
import json, re, statistics
from pathlib import Path
W = Path(__file__).resolve().parents[1] / "web"
f1 = json.load(open(W / "public/demo-data/figure1/figure1.json"))
src = (W / "src/locales/home.ts").read_text(); en = src[src.index("export const en"):src.index("export const zh")]
D = {m.group(1): json.loads(m.group(2)) for m in re.finditer(r'\n  "([^"]+)": ("(?:[^"\\]|\\.)*"),', en)}
D.update({m.group(1): m.group(2).replace("\\'", "'") for m in re.finditer(r"\n  '([^']+)': '((?:[^'\\]|\\.)*)',", en)})
f = lambda x, d: f"{x:.{d}f}"
P = {"t": f(f1["time_s"], 2), "knee": f(f1["knee_deg"], 1), "a": f(f1["activation"], 2), "rms": f(f1["rigid_aligned_rms_mm"], 1),
     "med": f(statistics.median(f1["trace"]["rms_mm"]), 1), "dmed": f(f1["native_diff_mm"]["median"], 1), "dmax": f(f1["native_diff_mm"]["max"], 1),
     "csa_on": f(f1["section"]["csa_cm2"]["active"], 1), "csa_off": f(f1["section"]["csa_cm2"]["passive"], 1),
     "th_on": f(f1["section"]["thickness_mm"]["active"], 1), "th_off": f(f1["section"]["thickness_mm"]["passive"], 1), "dmaxr": f"{f1['diff_map']['range_mm'][1]:g}"}
fill = lambda s: re.sub(r"\{(\w+)\}", lambda m: P.get(m.group(1), m.group(0)), s)
h = (W / "index.html").read_text()
h = re.sub(r'(<span id="f1-cap-body">)[^<]*(</span>)', lambda m: m.group(1) + fill(D["f1.cap"]) + m.group(2), h)
h = re.sub(r'(data-k="([\w.]+)">)(.*?)(</span>|</strong>)', lambda m: m.group(1) + fill(D[m.group(2)]) + m.group(4) if "<" not in D[m.group(2)] or "sub" in D[m.group(2)] else m.group(0), h)
h = re.sub(r'(<p class="f1-gate" id="f1-gate" data-k="f1.gate">)[^<]*(</p>)', lambda m: m.group(1) + fill(D["f1.gate"]) + m.group(2), h)
for k in ("f1.alt.a", "f1.alt.d"):
    h = re.sub(r'alt="[^"]*" data-i18n-alt="' + re.escape(k) + '"', lambda m: f'alt="{fill(D[k])}" data-i18n-alt="{k}"', h)
(W / "index.html").write_text(h); print("static Figure 1 text synced:", P)
