#!/bin/bash
#SBATCH --job-name=mimdt-perf
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=01:30:00
#SBATCH --output=logs/slurm/mimdt-perf-%j.out
# V4 performance comparison on one node and one browser: baseline V3 (98d5896) vs the working revision, both built here and
# served under /MIM-DT/ by the same static server. Protocol in web/tests/capture/perf_bench.mjs.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
BASE_SHA=${BASE_SHA:-98d5896}; B=$MIMDT_WORK/webbuild; SITE=$TMPDIR/site; mkdir -p $SITE
build() {  # $1 = source dir, $2 = site subdir
  apptainer exec --env MIMDT_DIST=$TMPDIR/dist_$2,npm_config_cache=$MIMDT_WORK/cache/npm $SIF_NODE bash -c "cd $1 && npx vite build > $TMPDIR/build_$2.log 2>&1"
  mkdir -p $SITE/$2 && cp -r $TMPDIR/dist_$2 $SITE/$2/MIM-DT
}
# baseline: exact tree of the baseline commit, sharing node_modules of the working build copy (same package-lock)
V3=$TMPDIR/v3src; mkdir -p $V3; git archive $BASE_SHA web | tar -x -C $V3; ln -s $B/node_modules $V3/web/node_modules
printf '{"commit":"%s","build_time":"bench","run_id":"local-slurm-%s"}\n' "$(git rev-parse $BASE_SHA)" "$SLURM_JOB_ID" > $V3/web/public/demo-data/build-info.json
rsync -a --delete --exclude node_modules --exclude dist web/ $B/
printf '{"commit":"%s","build_time":"bench","run_id":"local-slurm-%s"}\n' "$(git rev-parse HEAD)" "$SLURM_JOB_ID" > $B/public/demo-data/build-info.json
build $V3/web v3; build $B v4
cmp -s <(git diff --stat) /dev/null || echo "NOTE: working tree has uncommitted changes (revision = working tree on $(git rev-parse --short HEAD))"
OUT=${PERF_OUT:-$MIMDT_ROOT/results/metrics/web_perf_v4.json}
printf '{"v3_%s":{"base":"http://127.0.0.1:4177/v3/MIM-DT/","kind":"v3","commit":"%s"},"v4_working":{"base":"http://127.0.0.1:4177/v4/MIM-DT/","kind":"v4","commit":"%s+wt"}}' "$BASE_SHA" "$BASE_SHA" "$(git rev-parse --short HEAD)" > $TMPDIR/builds.json
apptainer exec --env HOME=$TMPDIR,PERF_JSON=$OUT,RUNS=${RUNS:-5},BUILDS_FILE=$TMPDIR/builds.json $SIF_PW bash -c \
  "cd $B && (python3 -m http.server 4177 --bind 127.0.0.1 --directory $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node tests/capture/perf_bench.mjs"
python3 -c "import json;d=json.load(open('$OUT'));[print(b,p,v['median']) for b in d['builds'] for p,v in d['builds'][b]['profiles'].items()]"
