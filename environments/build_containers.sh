#!/bin/bash
# Build MIM-DT Apptainer images (unprivileged, Helma frontend per NHR@FAU docs).
# Usage: bash environments/build_containers.sh [imaging|opensim|artisynth|node|all]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
: "${MIMDT_ENV_DIR:?set MIMDT_ENV_DIR to the directory that stores SIF images}"
BUILD_TMP=${MIMDT_BUILD_TMP:-${TMPDIR:-/tmp}/mimdt_build_$$}
mkdir -p "$MIMDT_ENV_DIR" "$BUILD_TMP"
export APPTAINER_TMPDIR=$BUILD_TMP APPTAINER_CACHEDIR=$BUILD_TMP/cache
build() {
  local name=$1
  if [ "$name" = playwright ]; then
    apptainer pull --force "$MIMDT_ENV_DIR/mimdt-playwright.sif" docker://mcr.microsoft.com/playwright:v1.49.1-jammy
  elif [ "$name" = node ]; then
    apptainer pull --force "$MIMDT_ENV_DIR/mimdt-node.sif" \
      docker://dockerhub-mirror.rrze.uni-erlangen.de/library/node:20.18.1-bookworm-slim
  else
    local extra=""
    # opensim/conda builds need no apt; the injected fakeroot daemon fails on Helma for them
    [ "$name" = opensim ] && extra="--ignore-fakeroot-command"
    apptainer build --force $extra "$MIMDT_ENV_DIR/mimdt-$name${SIF_SUFFIX:-}.sif" "$HERE/mimdt-$name.def"
  fi
  sha256sum "$MIMDT_ENV_DIR/mimdt-$name${SIF_SUFFIX:-}.sif" | tee "$MIMDT_ENV_DIR/mimdt-$name${SIF_SUFFIX:-}.sif.sha256"
}
target=${1:-all}
if [ "$target" = all ]; then for n in imaging opensim artisynth node; do build $n; done; else build "$target"; fi
rm -rf "$BUILD_TMP"
