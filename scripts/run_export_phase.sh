#!/bin/bash
# Export phase (one CPU job): web anatomy -> dynamic web data -> figures (xvfb) -> manifest.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
E="--env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_ROOT=$MIMDT_ROOT,MIMDT_DATA=$MIMDT_DATA,MIMDT_WORK=$MIMDT_WORK,MIMDT_EXTERNAL=$MIMDT_EXTERNAL,MPLCONFIGDIR=${TMPDIR:-/tmp}/mpl,PYTHONUNBUFFERED=1"
for s in ${STAGES:-06 11 13 12}; do
  f=$(ls scripts/${s}_*.py); echo "=== $f $(date -Is)"
  if [ "$s" = 13 ] || [ "$s" = 14 ]; then apptainer exec $E "$SIF_IMG" xvfb-run -a -s "-screen 0 2200x1600x24" python "$f"
  else apptainer exec $E "$SIF_IMG" python "$f"; fi
done
echo "=== done $(date -Is)"
