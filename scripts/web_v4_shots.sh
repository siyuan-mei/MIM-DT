#!/bin/bash
#SBATCH --job-name=mimdt-v4shots
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=00:30:00
#SBATCH --output=logs/slurm/mimdt-v4shots-%j.out
# V4 visual QA: build (node SIF, node-local output) and capture screenshots (playwright SIF, software WebGL) under /MIM-DT/.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; mkdir -p $B; rsync -a --delete --exclude node_modules --exclude dist web/ $B/
printf '{"commit":"%s","build_time":"%s","run_id":"local-slurm-%s"}\n' "$(git rev-parse HEAD)" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm $SIF_NODE bash -c "cd $B && npm run build 2>&1 | tail -15"
SITE=$TMPDIR/site; mkdir -p $SITE && cp -r $MIMDT_DIST $SITE/MIM-DT
OUT=${SHOT_OUT:-$MIMDT_ROOT/results/figures/web_screenshots_v4}; mkdir -p $OUT
apptainer exec --env HOME=$TMPDIR,SHOT_DIR=$OUT,BASE_URL=http://127.0.0.1:4176/MIM-DT/ $SIF_PW bash -c \
  "cd $B && (python3 -m http.server 4176 --bind 127.0.0.1 --directory $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node tests/capture/v4_shots.mjs"
ls $OUT | head -40
