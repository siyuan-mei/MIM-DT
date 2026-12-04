#!/bin/bash
#SBATCH --job-name=mimdt-fembnd
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=32
#SBATCH --mem=110G
#SBATCH --time=06:00:00
#SBATCH --output=logs/slurm/mimdt-fembnd-%j.out
# E30 boundary-model runner (deformable VI, distributed distal attachment). Usage: sbatch scripts/29_fem_boundary_runs.sh configs/fem_runs/<spec>.txt [parallel=8]
# Spec lines: "<tag> <parent_run> <ModelClass> <playFor_s> <model args...>"; $W = $MIMDT_WORK, $FV = $W/fem/vl, $TR = $W/fem/traj,
# $BI = $W/fem/boundary_v5/inputs. Output: $W/fem/boundary_v5/<spec>/ (a fresh attempt directory, never an existing one, E26).
# COMPLETED only if: launcher exit 0, terminal COMPLETED marker, strict reader (src/mimdt/fem_runs.py) accepts CSV/payload with the
# requested end time, and (with -viDir) the VI payload/CSV have one record per frame. Failures are kept (runs_index.txt).
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null; ls "$MIMDT_WORK/fem" >/dev/null
SPEC=$1; P=${2:-8}; NAME=$(basename "$SPEC" .txt)
export W=$MIMDT_WORK FV=$MIMDT_WORK/fem/vl TR=$MIMDT_WORK/fem/traj BI=$MIMDT_WORK/fem/boundary_v5/inputs O=$MIMDT_WORK/fem/boundary_v5/$NAME
export MIMDT_JAVA_MEM=${MIMDT_JAVA_MEM:-10g} MIMDT_SOLVER_THREADS=${MIMDT_SOLVER_THREADS:-4}
test ! -e "$O" || O=$MIMDT_WORK/fem/boundary_v5/${NAME}__attempt_$(date +%Y%m%d-%H%M%S)_${SLURM_JOB_ID:-local}
test ! -e "$O" || { echo "attempt dir $O exists, refusing to reuse"; exit 1; }
export O MIMDT_ARTI_CLASSES=$O/classes
mkdir -p "$O"; cp "$SPEC" "$O/spec.txt"; git rev-parse HEAD > "$O/git_commit.txt"; git status --porcelain src/artisynth scripts > "$O/git_dirty.txt"
( cd "$BI" && sha1sum vl_dist_weights.txt vi/*.txt ) > "$O/inputs_sha1.txt"
echo "attempt directory: $O"
bash scripts/artisynth.sh compile || { echo "compile failed"; exit 1; }
one() {
  local line="$1"; read -r tag parent cls T _ <<< "$line"; local args=$(echo "$line" | awk '{$1=""; $2=""; $3=""; $4=""; print}' | envsubst)
  local t0=$(date +%s)
  timeout 18000 bash scripts/artisynth.sh run "$cls" "$T" -dir "$FV" -out "$O" -tag "$tag" $args > "$O/$tag.stdout" 2>&1; local rc=$?
  local vid=$(echo "$args" | grep -o -- '-viDir [^ ]*' | cut -d' ' -f2)
  local chk=$(apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python -c "
import sys, re, os
from mimdt.fem_runs import read_completed_run, RunError
d, tag, dirm, vid = sys.argv[1:5]
n = sum(1 for l in open(dirm + '/nodes.txt') if l.strip())
hdr = open(d + '/' + tag + '_log.txt').read(); m = re.search(r'tEnd ([0-9.]+)', hdr)
try:
    r = read_completed_run(d, tag, n, mesh_dir=dirm, expect_t_end=float(m.group(1)) if m else None, load_nodes=False)
    if vid:
        nv = sum(1 for l in open(vid + '/nodes.txt') if l.strip()); sz = os.path.getsize(d + '/' + tag + '_vi_nodes.f32')
        rows = sum(1 for l in open(d + '/' + tag + '_vi.csv')) - 1
        if sz != r.n_frames * nv * 12 or rows != r.n_frames: raise RunError(f'VI payload {sz} B / {rows} rows for {r.n_frames} frames')
    print('OK')
except (RunError, OSError, AttributeError) as e: print('REJECT', str(e)[:150])
" "$O" "$tag" "$FV" "$vid" 2>&1 | tail -1)
  local st=FAILED reason=""
  if [ $rc -eq 0 ] && [ "$chk" = "OK" ]; then st=COMPLETED; else reason="rc=$rc check=[$chk]"; fi
  local msg=$(grep -m1 -E "inverted elements|Exception" "$O/$tag.stdout" | cut -c1-200)
  echo "$tag $st parent=$parent class=$cls wall_s=$(( $(date +%s) - t0 )) args=[$args] ${reason} ${msg}" >> "$O/runs_index.txt"
}
export -f one
grep -vE '^\s*(#|$)' "$SPEC" | xargs -P "$P" -I{} bash -c 'one "$@"' _ {}
echo DONE; sed "s#$MIMDT_WORK#\$MIMDT_WORK#g" "$O/runs_index.txt"
