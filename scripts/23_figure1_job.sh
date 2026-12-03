#!/bin/bash
#SBATCH --job-name=mimdt-fig1
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=4
#SBATCH --time=00:40:00
#SBATCH --output=logs/slurm/mimdt-fig1-%j.out
# V4 Figure 1 panels + paired solver-derived video (imaging-v2: pyvista/VTK under xvfb; playwright SIF: ffmpeg/libx264).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"
export FIG1_FRAMES=$TMPDIR/fig1_frames; mkdir -p $FIG1_FRAMES
python3 scripts/22_paired_anchor.py --check
time apptainer exec --env FIG1_FRAMES=$FIG1_FRAMES $SIF_IMG xvfb-run -a python scripts/23_figure1.py --video
t0=$(date +%s.%N)
apptainer exec $SIF_PW ffmpeg -y -loglevel error -framerate 50 -i $FIG1_FRAMES/frame_%03d.png -c:v libx264 -pix_fmt yuv420p -crf 26 -preset slow -movflags +faststart web/public/demo-data/figure1/paired.mp4
echo "encode_s $(echo "$(date +%s.%N) - $t0" | bc)"; ls -la web/public/demo-data/figure1/
# VP9/WebM alternative (browsers without H.264, e.g. open-source Chromium builds)
apptainer exec $SIF_PW ffmpeg -y -loglevel error -framerate 50 -i $FIG1_FRAMES/frame_%03d.png -c:v libvpx-vp9 -b:v 0 -crf 36 -row-mt 1 -pix_fmt yuv420p web/public/demo-data/figure1/paired.webm
ls -la web/public/demo-data/figure1/paired.*
