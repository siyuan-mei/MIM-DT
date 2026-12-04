#!/bin/bash
#SBATCH --job-name=mimdt-hm32
#SBATCH --partition=preempt_cpu
#SBATCH --account=iwi5
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --time=02:00:00
#SBATCH --output=logs/slurm/mimdt-hm32-%j.out
# Homepage scientific media (Figure 1 2x2 teaser + Figure 2 stills + manifests) from EXISTING outputs only.
#   render: imaging-v2 SIF (nibabel/scipy/pyvista under xvfb)  -> frames in node-local $TMPDIR, posters, figure2.*
#   encode: playwright SIF (ffmpeg/libx264/libvpx-vp9, python3 stdlib) -> mp4/webm + figure1_media.json
# One command:  sbatch scripts/32_homepage_media_job.sh
# Optional env: HM32_OUT (default web/public/media), HM32_MRI_STRIDE (2), HM32_MRI_FPS (25), HM32_VL_KEEP (0.68),
#   HM32_KEEP (":"-separated stems left untouched; default mri-input:mri-seg:automatic-segmentation:knee-motion:muscle-closeup; "" = regenerate all)
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"
ls "$MIMDT_DATA" "$MIMDT_WORK" >/dev/null                      # autofs: touch host-side before apptainer
export HM32_TMP=$TMPDIR/hm32 HM32_PREVIEW=$MIMDT_WORK/hm32_preview
rm -rf "$HM32_TMP" "$HM32_PREVIEW"; mkdir -p "$HM32_TMP" "$HM32_PREVIEW"
ENVS=PYTHONPATH=$MIMDT_ROOT/src,MIMDT_DATA=$MIMDT_DATA,HM32_TMP=$HM32_TMP,HM32_PREVIEW=$HM32_PREVIEW
for v in HM32_OUT HM32_MRI_STRIDE HM32_MRI_FPS HM32_VL_KEEP HM32_KEEP HM32_STAGES; do [ -n "${!v:-}" ] && ENVS=$ENVS,$v=${!v}; done
time apptainer exec --env "$ENVS" "$SIF_IMG" xvfb-run -a python scripts/32_homepage_media.py render
time apptainer exec --env "$ENVS" "$SIF_PW" python3 scripts/32_homepage_media.py encode
apptainer exec "$SIF_PW" ffmpeg -version | head -1
apptainer exec "$SIF_IMG" python -c "import pyvista, vtk, nibabel, scipy, PIL; print('pyvista', pyvista.__version__, 'vtk', vtk.vtkVersion.GetVTKVersion(), 'nibabel', nibabel.__version__, 'scipy', scipy.__version__, 'PIL', PIL.__version__)"
# extra QA frames from the encoded files (decoded back), for visual checks
for f in automatic-segmentation motions/seated-extension/full-anatomy motions/seated-extension/muscle-closeup motions/squat/full-anatomy motions/squat/muscle-closeup; do
  apptainer exec "$SIF_PW" ffmpeg -y -loglevel error -i web/public/media/figure1/$f.mp4 -vf "select=eq(n\,0)+eq(n\,60)+eq(n\,100)" -vsync 0 "$HM32_PREVIEW/dec_${f//\//_}_%d.png"
done
ls -laR web/public/media/figure1 web/public/media/figure2
