#!/bin/bash
#SBATCH --job-name=mimdt-emg-v4
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=2
#SBATCH --time=00:20:00
#SBATCH --output=logs/slurm/mimdt-emg-v4-%j.out
# V4: rerun stage 10 with anti-aliased display resampling; verify every solver-relevant 50 Hz array is bit-identical.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_DATA" "$MIMDT_WORK" >/dev/null
cp web/public/demo-data/signals/emg_uci_n1_seated.json $TMPDIR/emg_before.json; cp results/deformation/emg_report.json $TMPDIR/rep_before.json 2>/dev/null || true
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python scripts/10_emg_activation.py > $TMPDIR/s10.log
python3 - <<PY
import json, numpy as np
a=json.load(open("$TMPDIR/emg_before.json")); b=json.load(open("web/public/demo-data/signals/emg_uci_n1_seated.json"))
same=["time","knee_deg","excitation","activation_VM","activation_RF"]+[f"channels.{c}.{k}" for c in a["channels"] for k in ("envelope_mV_50hz","excitation_50hz","activation_50hz")]
def g(d,p):
    for k in p.split("."): d=d[k]
    return d
bad=[p for p in same if g(a,p)!=g(b,p)]
assert not bad, ("solver-relevant arrays changed", bad)
x=np.array(a["channels"]["VM"]["bandpass_mV_250hz"]); y=np.array(b["channels"]["VM"]["bandpass_mV_250hz"])
print("solver-relevant arrays identical:", len(same), "| VM display bandpass len", len(x), len(y), "rms old/new", x.std().round(5), y.std().round(5))
PY
