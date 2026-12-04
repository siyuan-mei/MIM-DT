#!/bin/bash
#SBATCH --job-name=mimdt-deve2e
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=16G
#SBATCH --time=00:30:00
#SBATCH --output=logs/slurm/mimdt-deve2e-%j.out
# Fast iteration: production build of the working tree + selected Playwright specs under /MIM-DT/. Usage: sbatch scripts/web_dev_e2e.sh <spec...>
set -euo pipefail
P0=$((4000 + ${SLURM_JOB_ID:-0} % 300))   # per-job port: concurrent jobs on a shared node must not hit each other's server
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webdev; mkdir -p $B; rsync -a --delete --exclude node_modules --exclude dist web/ $B/; ln -sfn $MIMDT_WORK/webbuild/node_modules $B/node_modules
printf '{"commit":"%s","build_time":"%s","run_id":"local-dev-%s"}\n' "$(git rev-parse HEAD)+worktree" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist
apptainer exec --env MIMDT_DIST=$MIMDT_DIST $SIF_NODE bash -c "cd $B && npx vite build 2>&1 | tail -2"
SITE=$TMPDIR/site; mkdir -p $SITE && cp -r $MIMDT_DIST $SITE/MIM-DT
apptainer exec --env HOME=$TMPDIR,SHOT_DIR=$MIMDT_WORK/devshots,BASE_URL=http://127.0.0.1:$P0/MIM-DT/ $SIF_PW bash -c \
  "mkdir -p \$SHOT_DIR; cd $B && (python3 $MIMDT_ROOT/scripts/serve_range.py $P0 $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && npx playwright test $* 2>&1"
