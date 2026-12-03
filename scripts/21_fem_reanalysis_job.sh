#!/bin/bash
#SBATCH --job-name=mimdt-fem-reana
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --time=04:00:00
#SBATCH --output=logs/slurm/mimdt-fem-reana-%j.out
# E26: re-run the corrected analysis (strict reader, all-row extrema, consecutive-frame sliding, CSA nesting check, both force-sign
# candidates) on the deployed matrices into results/fem_diag/reanalysis/ (published results/deformation/*.json are not overwritten),
# then the failure-investigation summary and the promotion gate.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
PY="apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_WORK=$MIMDT_WORK $SIF_IMG python"
export OMP_NUM_THREADS=1
for M in ${MATRICES:-traj_m3 traj_m3_retry}; do
  $PY scripts/18_fem_trajectory_analysis.py $M --out-dir $TMPDIR/reanalysis --compare M3_uci_cycle:M3_uci_cycle_passive,M3_uci_full:M3_uci_full_passive > $TMPDIR/reana_$M.log 2>&1 &
done
$PY scripts/21_fem_diag_analysis.py --pen-step 1 > $TMPDIR/diag.log 2>&1 &
$PY scripts/21_fem_extrema_audit.py
$PY scripts/21_fem_promotion_gate.py > results/fem_diag/promotion_gate_stdout.txt
wait
mkdir -p results/fem_diag/reanalysis; cp $TMPDIR/reanalysis/fem_traj_*.json results/fem_diag/reanalysis/   # summaries only (per-run metrics stay in $MIMDT_WORK)
mkdir -p $MIMDT_WORK/fem/diag_v4/reanalysis_metrics; cp $TMPDIR/reanalysis/*_metrics.json $MIMDT_WORK/fem/diag_v4/reanalysis_metrics/
cat $TMPDIR/reana_*.log $TMPDIR/diag.log | tail -80
