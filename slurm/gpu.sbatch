#!/bin/bash -l
# Generic MIM-DT single-H100 job (imaging container). Usage:
#   sbatch slurm/gpu.sbatch path/to/script.py [args...]
#SBATCH --job-name=mimdt-gpu
#SBATCH --partition=h100
#SBATCH --gres=gpu:h100:1
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=16
#SBATCH --time=01:00:00
#SBATCH --output=logs/slurm/%x-%j.out
#SBATCH --export=NONE
unset SLURM_EXPORT_ENV
set -euo pipefail
cd "${SLURM_SUBMIT_DIR}"
source env.sh
# $WORK (/home/woody) is NOT mounted on Helma h100 nodes (verified 2026-12-03, job 1532275):
# stage pinned external code + weights from the workspace archive into job-local $TMPDIR.
export MIMDT_WORK=$TMPDIR/mimdt_work MIMDT_EXTERNAL=$TMPDIR/external
mkdir -p "$MIMDT_WORK" "$MIMDT_EXTERNAL"
export MPLCONFIGDIR=$TMPDIR/mpl XDG_CACHE_HOME=$TMPDIR/cache PIP_CACHE_DIR=$TMPDIR/pip TORCH_HOME=$TMPDIR/torch
tar -xf "$MIMDT_MODELS/musclemap_35a2138_weights_v1.4.tar" -C "$MIMDT_EXTERNAL"
echo "job=$SLURM_JOB_ID node=$(hostname) partition=$SLURM_JOB_PARTITION start=$(date -Is)"
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv
echo "container=$SIF_IMG sha256=$(cut -d' ' -f1 ${SIF_IMG}.sha256)"
nvidia-smi --query-gpu=timestamp,memory.used,utilization.gpu --format=csv -l 2 > logs/slurm/gpumem-${SLURM_JOB_ID}.csv &
MON=$!
apptainer exec --nv --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_ROOT=$MIMDT_ROOT,MIMDT_DATA=$MIMDT_DATA,MIMDT_WORK=$MIMDT_WORK,MIMDT_EXTERNAL=$MIMDT_EXTERNAL,PYTHONUNBUFFERED=1,TMPDIR=${TMPDIR:-/tmp} \
   "$SIF_IMG" python "$@"
kill $MON || true
echo "peak_gpu_mem_MiB=$(awk -F', ' 'NR>1{gsub(/ MiB/,"",$2); if($2>m)m=$2} END{print m}' logs/slurm/gpumem-${SLURM_JOB_ID}.csv)"
echo "end=$(date -Is)"
