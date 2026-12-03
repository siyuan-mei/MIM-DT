#!/bin/bash
#SBATCH --job-name=mimdt-video
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=00:45:00
#SBATCH --output=logs/slurm/mimdt-video-%j.out
# E22: poster + MP4 fallback rendered by the REAL homepage viewer (same assets, same camera) frame by frame, then H.264.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
B=$MIMDT_WORK/webbuild; mkdir -p $B; rsync -a --delete --exclude node_modules --exclude dist web/ $B/
# like CI (deploy-pages.yml): build provenance for the footer, written into the build copy only
printf '{"commit":"%s","build_time":"%s","run_id":"local-slurm-%s"}\n' "$(git rev-parse HEAD)" "$(date -u +'%Y-%m-%d %H:%M UTC')" "${SLURM_JOB_ID:-none}" > $B/public/demo-data/build-info.json
export MIMDT_DIST=$TMPDIR/dist
apptainer exec --env MIMDT_DIST=$MIMDT_DIST,npm_config_cache=$MIMDT_WORK/cache/npm $SIF_NODE bash -c "cd $B && npm run build"
SITE=$TMPDIR/site; mkdir -p $SITE && cp -r $MIMDT_DIST $SITE/MIM-DT
OUT=$MIMDT_ROOT/web/public/demo-data/clips; FR=$TMPDIR/frames; mkdir -p $FR
for CLIP in ${CLIPS:-uci_cycle_active}; do
  rm -rf $FR/*; NAME=$([ "$CLIP" = "${DEFAULT_CLIP:-uci_cycle_active}" ] && echo hero || echo $CLIP)
  apptainer exec --env HOME=$TMPDIR,BASE_URL=http://127.0.0.1:4175/MIM-DT/,FRAME_DIR=$FR,CLIP=$CLIP,STEP=${STEP:-2} $SIF_PW bash -c \
    "cd $B && (python3 -m http.server 4175 --bind 127.0.0.1 --directory $SITE > $TMPDIR/http.log 2>&1 &) && sleep 1 && node tests/capture/capture_video.mjs"
  FPS=$(cat $FR/fps.txt); POSTER=$(cat $FR/poster_index.txt)
  apptainer exec $SIF_PW bash -c "ffmpeg -y -loglevel error -framerate $FPS -i $FR/f_%04d.png -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -c:v libx264 -pix_fmt yuv420p -crf 27 -preset slow -movflags +faststart $OUT/$NAME.mp4 && \
    ffmpeg -y -loglevel error -i $FR/f_$(printf %04d $POSTER).png -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -q:v 4 $OUT/${NAME}_poster.jpg"
  cp $FR/capture.json $MIMDT_ROOT/results/metrics/video_capture_$CLIP.json
  ls -la $OUT/$NAME.mp4 $OUT/${NAME}_poster.jpg
done
