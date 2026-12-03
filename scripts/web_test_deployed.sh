#!/bin/bash
#SBATCH --job-name=mimdt-livetest
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=00:30:00
#SBATCH --output=logs/slurm/mimdt-livetest-%j.out
# Playwright e2e test against the deployed GitHub Pages site (compute nodes reach the internet via the NHR proxy).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; rsync -a --exclude node_modules --exclude dist web/ $B/
S=$MIMDT_ROOT/results/figures/web_screenshots_deployed; mkdir -p $S
apptainer exec --env HOME=$TMPDIR,SHOT_DIR=$S,BASE_URL=https://siyuan-mei.github.io/MIM-DT/,PW_PROXY=http://proxy.nhr.fau.de:80 $SIF_PW \
  bash -c "cd $B && npx playwright test 2>&1" | tee $MIMDT_ROOT/results/metrics/web_e2e_deployed_log.txt
