#!/bin/bash
#SBATCH --job-name=mimdt-hsmraudit
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=24G
#SBATCH --time=01:30:00
#SBATCH --output=logs/slurm/mimdt-hsmraudit-%j.out
# Final-homepage audit (tests/capture/hsmr_audit.mjs). Usage: sbatch scripts/web_hsmr_audit.sh <tag> [git-rev|WORKTREE]; screenshots go to $MIMDT_WORK/hsmr_audit_shots
#   tag: output prefix (e.g. before / after); rev: build web/ from that git revision (git archive) or the working tree (default).
set -euo pipefail
P0=$((4000 + ${SLURM_JOB_ID:-0} % 300))   # per-job port: concurrent jobs on a shared node must not hit each other's server
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
TAG=${1:-audit}; REV=${2:-WORKTREE}
B=$MIMDT_WORK/webhsmr_$TAG; rm -rf $B; mkdir -p $B
if [ "$REV" = WORKTREE ]; then rsync -a --exclude node_modules --exclude dist web/ $B/; COMMIT=$(git rev-parse HEAD)+worktree
else git archive "$REV" web | tar -x -C $B --strip-components=1; COMMIT=$(git rev-parse "$REV"); fi
cp web/tests/capture/hsmr_audit.mjs $B/tests/capture/hsmr_audit.mjs   # same audit code for before and after
ln -s $MIMDT_WORK/webbuild/node_modules $B/node_modules
printf '{"commit":"%s","build_time":"%s","run_id":"local-audit-%s"}\n' "$COMMIT" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm $SIF_NODE bash -c "cd $B && npm run build 2>&1 | tail -5"
SITE=$TMPDIR/site; mkdir -p $SITE && cp -r $MIMDT_DIST $SITE/MIM-DT
OUT=$MIMDT_WORK/hsmr_audit_shots; mkdir -p $OUT results/metrics
apptainer exec --env HOME=$TMPDIR,SHOT_DIR=$OUT,AUDIT_OUT=$MIMDT_ROOT/results/metrics/web_hsmr_audit_$TAG.json,AUDIT_TAG=$TAG,BASE_URL=http://127.0.0.1:$P0/MIM-DT/ $SIF_PW bash -c \
  "cd $B && (python3 $MIMDT_ROOT/scripts/serve_range.py $P0 $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node tests/capture/hsmr_audit.mjs"
rm -rf $B
