#!/bin/bash
# Single bounded retry of the diverged a=1.0 VL run: slower ramp (2 s) and smaller step (1 ms).
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
O=$MIMDT_WORK/fem/vl_runs/main; t0=$(date +%s)
bash scripts/artisynth.sh run VLFemModel 2.5 -dir $MIMDT_WORK/fem/vl -out $O -tag act_a1.0_retry -a 1.0 -c10 500 -kappa 1e7 -ktendon 2e5 -dt 0.001 -tramp 2.0 > $O/act_a1.0_retry.stdout 2>&1
n=$(ls $O/act_a1.0_retry_hold.txt 2>/dev/null | wc -l); err=$(grep -m1 -o "[0-9]* inverted elements" $O/act_a1.0_retry.stdout || true)
echo "act_a1.0_retry states=$n wall_s=$(( $(date +%s)-t0 )) args=[-a 1.0 -c10 500 -kappa 1e7 -ktendon 2e5 -dt 0.001 -tramp 2.0 (retry 1 of 1)] ${err:+FAILED:$err}" | tee -a $O/runs_index.txt
