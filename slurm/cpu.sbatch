#!/bin/bash -l
# Generic MIM-DT CPU job (imaging/opensim container). Usage:
#   sbatch [--cpus-per-task=N --time=HH:MM:SS] slurm/cpu.sbatch img|osim path/to/script.py [args...]
#SBATCH --job-name=mimdt-cpu
#SBATCH --partition=preempt_cpu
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
# trigger autofs mount of $WORK on the host before binding /home into the container
ls "$MIMDT_WORK" "$MIMDT_EXTERNAL" > /dev/null || { echo "WORK not mounted on $(hostname)"; exit 3; }
export OMP_NUM_THREADS=${SLURM_CPUS_PER_TASK} MKL_NUM_THREADS=${SLURM_CPUS_PER_TASK}
echo "job=$SLURM_JOB_ID node=$(hostname) partition=$SLURM_JOB_PARTITION cpus=$SLURM_CPUS_PER_TASK start=$(date -Is)"
which=$1; shift
sif=$SIF_IMG; [ "$which" = osim ] && sif=$SIF_OSIM
echo "container=$sif sha256=$(cut -d' ' -f1 ${sif}.sha256)"
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_ROOT=$MIMDT_ROOT,MIMDT_DATA=$MIMDT_DATA,MIMDT_WORK=$MIMDT_WORK,MIMDT_EXTERNAL=$MIMDT_EXTERNAL,PYTHONUNBUFFERED=1,MPLCONFIGDIR=${TMPDIR:-/tmp}/mpl,TMPDIR=${TMPDIR:-/tmp} \
   "$sif" python "$@"
echo "end=$(date -Is)"
