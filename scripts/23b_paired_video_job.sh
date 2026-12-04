#!/bin/bash
#SBATCH --job-name=mimdt-pairvid
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=24G
#SBATCH --time=00:40:00
#SBATCH --output=logs/slurm/mimdt-pairvid-%j.out
# V5: language-neutral paired movie (no English "knee"/time text burned over the muscle; the page readout shows t, frame, θ, a).
# Same derived frames and camera as scripts/23_figure1.py; the published panels and figure1.json numbers are NOT re-rendered
# (FIG1_OUT points to a scratch dir); only paired_poster.webp, paired.mp4 and paired.webm are replaced, and the figure1.json
# "video" block gains the timing/label metadata used by the page (encoded vs recorded time, peak frame, frame map = identity).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
export FIG1_FRAMES=$TMPDIR/fig1_frames FIG1_OUT=$TMPDIR/fig1_out; mkdir -p $FIG1_FRAMES $FIG1_OUT
apptainer exec --env FIG1_FRAMES=$FIG1_FRAMES,FIG1_OUT=$FIG1_OUT $SIF_IMG xvfb-run -a python scripts/23_figure1.py --video
F=web/public/demo-data/figure1
cp $FIG1_OUT/paired_poster.webp $F/paired_poster.webp
apptainer exec $SIF_PW ffmpeg -y -loglevel error -framerate 50 -i $FIG1_FRAMES/frame_%03d.png -c:v libx264 -pix_fmt yuv420p -crf 26 -preset slow -movflags +faststart $F/paired.mp4
apptainer exec $SIF_PW ffmpeg -y -loglevel error -framerate 50 -i $FIG1_FRAMES/frame_%03d.png -c:v libvpx-vp9 -b:v 0 -crf 36 -row-mt 1 -pix_fmt yuv420p $F/paired.webm
apptainer exec $SIF_PW ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate,nb_read_frames -show_entries format=duration -of compact $F/paired.mp4
apptainer exec $SIF_PW ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate,nb_read_frames -show_entries format=duration -of compact $F/paired.webm
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python - <<'PY'
import json
p = "web/public/demo-data/figure1/figure1.json"; f = json.load(open(p)); v = f["video"]
new = json.load(open(__import__("os").environ["FIG1_OUT"] + "/figure1.json"))
assert new["frame"] == f["frame"] and abs(new["rigid_aligned_rms_mm"] - f["rigid_aligned_rms_mm"]) < 1e-9, "derived result changed"
t = f["trace"]["time_s"]
v.update({"webm": "figure1/paired.webm", "peak_frame": f["frame"], "encoded_duration_s": round(v["frames"] / v["fps"], 3),
          "recorded_time_s": [t[0], t[-1]], "frame_map": "identity: encoded frame i = solver output frame i (no decimation)",
          "layout": "left: activation on (a(t)); right: activation off (a = 0); same camera and scale",
          "burned_labels": "language-neutral: 'a = …' per side and the mm scale bar only; time, frame and θ (knee flexion) are shown by the page readout"})
json.dump(f, open(p, "w"), separators=(",", ":")); print("figure1.json video:", v)
PY
ls -la $F/paired*
