#!/bin/bash
#SBATCH --job-name=mimdt-webtest
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=00:40:00
#SBATCH --output=logs/slurm/mimdt-webtest-%j.out
# Production build (Node SIF) + headless Chromium e2e test and screenshots (Playwright SIF, software WebGL).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; mkdir -p $B
rsync -a --delete --exclude node_modules --exclude dist web/ $B/
export MIMDT_DIST=$TMPDIR/dist   # node-local: vite output on NFS ($WORK) hangs
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm,PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 $SIF_NODE bash -c "cd $B && (test -d node_modules || npm ci --no-audit --no-fund) && npx vitest run && npm run build"
SHOTS=$MIMDT_ROOT/results/figures/web_screenshots_v2; mkdir -p $SHOTS
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,HOME=$TMPDIR,SHOT_DIR=$SHOTS,PERF_OUT=$MIMDT_ROOT/results/metrics/web_perf.json $SIF_PW bash -c "cd $B && node --version && npx playwright --version && npx playwright test 2>&1" | tee $MIMDT_ROOT/results/metrics/web_e2e_log.txt
du -sh $MIMDT_DIST; (cd $MIMDT_DIST && find . -type f | wc -l)
# offline package (compiled site + permitted demo data)
mkdir -p $MIMDT_WORK/offline && rsync -a --delete $MIMDT_DIST/ $MIMDT_WORK/offline/MIM-DT-demo/
cp $MIMDT_ROOT/docs/web_demo.md $MIMDT_WORK/offline/MIM-DT-demo/README_OFFLINE.md 2>/dev/null || true
(cd $MIMDT_WORK/offline && tar -czf MIM-DT-demo-offline.tar.gz MIM-DT-demo && ls -la MIM-DT-demo-offline.tar.gz)
