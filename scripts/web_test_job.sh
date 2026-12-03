#!/bin/bash
#SBATCH --job-name=mimdt-webtest
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=01:00:00
#SBATCH --output=logs/slurm/mimdt-webtest-%j.out
# Production build (Node SIF) + headless Chromium e2e test and screenshots (Playwright SIF, software WebGL).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; mkdir -p $B
rsync -a --delete --exclude node_modules --exclude dist web/ $B/
# like CI (deploy-pages.yml): build provenance for the footer, written into the build copy only
printf '{"commit":"%s","build_time":"%s","run_id":"local-slurm-%s"}\n' "$(git rev-parse HEAD)" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist   # node-local: vite output on NFS ($WORK) hangs
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm,PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 $SIF_NODE bash -c "cd $B && (test -d node_modules || npm ci --no-audit --no-fund) && npx vitest run && npm run build"
SHOTS=$MIMDT_ROOT/results/figures/web_screenshots_v3; mkdir -p $SHOTS
# serve the build under the GitHub Pages project subpath /MIM-DT/ (static server, no SPA rewrites — like Pages)
SITE=$TMPDIR/site; mkdir -p $SITE && rm -rf $SITE/MIM-DT && cp -r $MIMDT_DIST $SITE/MIM-DT
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,HOME=$TMPDIR,SHOT_DIR=$SHOTS,PERF_OUT=$MIMDT_ROOT/results/metrics/web_perf.json,BASE_URL=http://127.0.0.1:4174/MIM-DT/ $SIF_PW bash -c \
  "cd $B && (python3 -m http.server 4174 --bind 127.0.0.1 --directory $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node --version && npx playwright --version && npx playwright test 2>&1" | tee $MIMDT_ROOT/results/metrics/web_e2e_log.txt
du -sh $MIMDT_DIST; (cd $MIMDT_DIST && find . -type f | wc -l)
# offline package (compiled site + permitted demo data)
mkdir -p $MIMDT_WORK/offline && rsync -a --delete $MIMDT_DIST/ $MIMDT_WORK/offline/MIM-DT-demo/
cp $MIMDT_ROOT/docs/web_demo.md $MIMDT_WORK/offline/MIM-DT-demo/README_OFFLINE.md 2>/dev/null || true
(cd $MIMDT_WORK/offline && tar -czf MIM-DT-demo-offline.tar.gz MIM-DT-demo && ls -la MIM-DT-demo-offline.tar.gz)
