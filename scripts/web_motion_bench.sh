#!/bin/bash
#SBATCH --job-name=mimdt-motionbench
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=16G
#SBATCH --time=00:40:00
#SBATCH --output=logs/slurm/mimdt-motionbench-%j.out
# Paired-motion benchmark (web/tests/capture/motion_bench.mjs). Usage: sbatch scripts/web_motion_bench.sh <tag> [git-rev|WORKTREE]
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
TAG=${1:-bench}; REV=${2:-WORKTREE}; B=$MIMDT_WORK/webbench_$TAG; rm -rf $B; mkdir -p $B; PORT=$((4200 + ${SLURM_JOB_ID:-0} % 700))   # unique per job (shared nodes)
if [ "$REV" = WORKTREE ]; then rsync -a --exclude node_modules --exclude dist web/ $B/; else git archive "$REV" web | tar -x -C $B --strip-components=1; fi
cp web/tests/capture/motion_bench.mjs $B/tests/capture/; ln -s $MIMDT_WORK/webbuild/node_modules $B/node_modules
export MIMDT_DIST=$TMPDIR/dist; apptainer exec --env MIMDT_DIST=$MIMDT_DIST $SIF_NODE bash -c "cd $B && npx vite build 2>&1 | tail -1"
SITE=$TMPDIR/site; mkdir -p $SITE && cp -r $MIMDT_DIST $SITE/MIM-DT
apptainer exec --env HOME=$TMPDIR,BENCH_OUT=$MIMDT_ROOT/results/metrics/web_motion_$TAG.json,BENCH_TAG=$TAG,BASE_URL=http://127.0.0.1:$PORT/MIM-DT/ $SIF_PW bash -c \
  "cd $B && (python3 $MIMDT_ROOT/scripts/serve_range.py $PORT $SITE > /dev/null 2>&1 &) && sleep 1 && node tests/capture/motion_bench.mjs"
rm -rf $B
