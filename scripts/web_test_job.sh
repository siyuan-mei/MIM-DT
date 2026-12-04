#!/bin/bash
#SBATCH --job-name=mimdt-webtest
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=01:00:00
#SBATCH --output=logs/slurm/mimdt-webtest-%j.out
# Production build (Node SIF) + headless Chromium e2e test and screenshots (Playwright SIF, software WebGL).
set -euo pipefail
P0=$((4000 + ${SLURM_JOB_ID:-0} % 300))   # per-job port: concurrent jobs on a shared node must not hit each other's server
P1=$((4300 + ${SLURM_JOB_ID:-0} % 300))   # per-job port: concurrent jobs on a shared node must not hit each other's server
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; mkdir -p $B
rsync -a --delete --exclude node_modules --exclude dist web/ $B/
# like CI (deploy-pages.yml): build provenance for the footer, written into the build copy only
printf '{"commit":"%s","build_time":"%s","run_id":"local-slurm-%s"}\n' "$(git rev-parse HEAD)" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist   # node-local: vite output on NFS ($WORK) hangs
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm,PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 $SIF_NODE bash -c "cd $B && (test -d node_modules || npm ci --no-audit --no-fund) && npx vitest run && npm run build"
SHOTS=$MIMDT_ROOT/results/figures/web_screenshots_v4/e2e; mkdir -p $SHOTS
# serve the build under the GitHub Pages project subpath /MIM-DT/ (static server, no SPA rewrites — like Pages)
SITE=$TMPDIR/site; mkdir -p $SITE && rm -rf $SITE/MIM-DT && cp -r $MIMDT_DIST $SITE/MIM-DT
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,HOME=$TMPDIR,SHOT_DIR=$SHOTS,PERF_OUT=$MIMDT_ROOT/results/metrics/web_perf.json,BASE_URL=http://127.0.0.1:$P0/MIM-DT/ $SIF_PW bash -c \
  "cd $B && (python3 $MIMDT_ROOT/scripts/serve_range.py $P0 $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node --version && npx playwright --version && npx playwright test 2>&1" | tee $MIMDT_ROOT/results/metrics/web_e2e_log.txt
du -sh $MIMDT_DIST; (cd $MIMDT_DIST && find . -type f | wc -l)
# offline package (compiled site + permitted demo data)
mkdir -p $MIMDT_WORK/offline && rsync -a --delete $MIMDT_DIST/ $MIMDT_WORK/offline/MIM-DT-demo/
cp $MIMDT_ROOT/docs/web_demo.md $MIMDT_WORK/offline/MIM-DT-demo/README_OFFLINE.md
cp $MIMDT_ROOT/LICENSE $MIMDT_ROOT/THIRD_PARTY_NOTICES.md $MIMDT_WORK/offline/MIM-DT-demo/   # licence + data attributions travel with the package
(cd $MIMDT_WORK/offline && tar -czf MIM-DT-demo-offline.tar.gz MIM-DT-demo && ls -la MIM-DT-demo-offline.tar.gz && sha256sum MIM-DT-demo-offline.tar.gz | tee MIM-DT-demo-offline.tar.gz.sha256)
# offline check: extract the archive and run the same e2e suite against it served at the server ROOT (not /MIM-DT/)
OFF=$TMPDIR/offline_check; rm -rf $OFF && mkdir -p $OFF && tar -xzf $MIMDT_WORK/offline/MIM-DT-demo-offline.tar.gz -C $OFF
apptainer exec --env HOME=$TMPDIR,SHOT_DIR=$OFF/shots,BASE_URL=http://127.0.0.1:$P1/ $SIF_PW bash -c \
  "cd $B && (python3 $MIMDT_ROOT/scripts/serve_range.py $P1 $OFF/MIM-DT-demo > $TMPDIR/http_off.log 2>&1 &) && sleep 1 && npx playwright test 2>&1" | tee $MIMDT_ROOT/results/metrics/web_e2e_offline_log.txt
