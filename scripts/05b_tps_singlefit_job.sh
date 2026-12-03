#!/bin/bash
#SBATCH --job-name=mimdt-tps-v2
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=4
#SBATCH --time=00:40:00
#SBATCH --output=logs/slurm/mimdt-tps-v2-%j.out
# V4: rerun stage 05 twice into versioned dirs: legacy refit (reproduces the historical outputs) and single-fit (fix);
# then measure the change at every warped path point / wrap centre / joint check (scripts/05c_compare_tps.py).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python scripts/05_register_bones_tps.py --out-tag=v4legacy --legacy-refit > /dev/null
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python scripts/05_register_bones_tps.py --out-tag=v4single > /dev/null
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python scripts/05c_compare_tps.py
