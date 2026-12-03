#!/bin/bash
# Build/test the web demo locally inside the Node SIF, in a $MIMDT_WORK copy (keeps node_modules off /hnvme).
# Usage: bash scripts/web_local.sh install|build|test|lock
set -euo pipefail
source "$(dirname "$0")/../env.sh"
B=$MIMDT_WORK/webbuild
mkdir -p "$B"
rsync -a --delete --exclude node_modules --exclude dist "$MIMDT_ROOT/web/" "$B/"
run() { apptainer exec --env npm_config_cache=$MIMDT_WORK/cache/npm "$SIF_NODE" bash -c "cd $B && $*"; }
case "${1:-build}" in
  lock)    run "npm install --no-audit --no-fund" && cp "$B/package-lock.json" "$MIMDT_ROOT/web/package-lock.json" ;;
  install) run "npm ci --no-audit --no-fund" ;;
  build)   [ -d "$B/node_modules" ] || run "npm ci --no-audit --no-fund"; run "npm run build" ;;
  test)    [ -d "$B/node_modules" ] || run "npm ci --no-audit --no-fund"; run "npx vitest run" ;;
esac
