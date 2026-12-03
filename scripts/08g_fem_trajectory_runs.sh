#!/bin/bash
#SBATCH --job-name=mimdt-femtraj
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=32
#SBATCH --mem=96G
#SBATCH --time=03:00:00
#SBATCH --output=logs/slurm/mimdt-femtraj-%j.out
# E17-E19 driven FEM matrix. Usage: sbatch scripts/08g_fem_trajectory_runs.sh configs/fem_runs/<matrix>.txt [parallel=8]
# Spec lines: "<tag> <playFor_s> <VLFemTrajectory args...>"; $W = $MIMDT_WORK, $FV = $W/fem/vl, $TR = $W/fem/traj.
# Every run is recorded in <out>/runs_index.txt as COMPLETED or FAILED (with the solver message); failures are kept.
# E26 integrity: every launch writes a FRESH attempt directory (never an existing one: an old COMPLETED marker could be mistaken for a
# new result); a run is COMPLETED only if the launcher exit code is 0, the log ends with the single terminal COMPLETED marker, the solver
# reached the requested end time (log tEnd), and the strict reader (src/mimdt/fem_runs.py) accepts CSV/payload; the mesh id
# (sha1 of nodes.txt + elems.txt of the -dir actually used) is recorded per run.
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
SPEC=$1; P=${2:-8}; NAME=$(basename "$SPEC" .txt)
export W=$MIMDT_WORK FV=$MIMDT_WORK/fem/vl TR=$MIMDT_WORK/fem/traj MIMDT_JAVA_MEM=${MIMDT_JAVA_MEM:-8g}
O=$MIMDT_WORK/fem/vl_traj/$NAME
if [ -e "$O" ]; then O=$MIMDT_WORK/fem/vl_traj/${NAME}__attempt_$(date +%Y%m%d-%H%M%S)_${SLURM_JOB_ID:-local}; fi
test ! -e "$O" || { echo "attempt dir $O exists, refusing to reuse"; exit 1; }
export O MIMDT_ARTI_CLASSES=$O/classes
mkdir -p "$O"; cp "$SPEC" "$O/spec.txt"; git rev-parse HEAD > "$O/git_commit.txt"; git status --porcelain src > "$O/git_dirty_src.txt"
echo "attempt directory: $O"
bash scripts/artisynth.sh compile || { echo "compile failed"; exit 1; }
one() {
  local line="$1"; local tag=$(echo "$line" | awk '{print $1}') T=$(echo "$line" | awk '{print $2}'); local args=$(echo "$line" | awk '{$1=""; $2=""; print}' | envsubst)
  local dir=$FV; local m=$(echo "$args" | grep -o -- '-dir [^ ]*' | tail -1 | cut -d' ' -f2); [ -n "$m" ] && dir=$m
  local mid=$(cat "$dir/nodes.txt" "$dir/elems.txt" | sha1sum | cut -c1-12)
  local t0=$(date +%s)
  bash scripts/artisynth.sh run VLFemTrajectory "$T" -dir "$FV" -out "$O" -tag "$tag" $args > "$O/$tag.stdout" 2>&1; local rc=$?
  local st=FAILED reason=""
  local chk=$(apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python -c "
import sys, re
from mimdt.fem_runs import read_completed_run, RunError
d, tag, dirm = sys.argv[1:4]
n = sum(1 for l in open(dirm + '/nodes.txt') if l.strip())
hdr = open(d + '/' + tag + '_log.txt').read(); m = re.search(r'tEnd ([0-9.]+)', hdr)
try:
    read_completed_run(d, tag, n, mesh_dir=dirm, expect_t_end=float(m.group(1)) if m else None); print('OK')
except (RunError, OSError) as e: print('REJECT', str(e)[:150])
" "$O" "$tag" "$dir" 2>&1 | tail -1)
  if [ $rc -eq 0 ] && [ "$chk" = "OK" ]; then st=COMPLETED; else reason="rc=$rc check=[$chk]"; fi
  local msg=$(grep -m1 -E "inverted elements|Exception" "$O/$tag.stdout" | cut -c1-160)
  echo "$tag $st wall_s=$(( $(date +%s) - t0 )) mesh=$mid args=[$args] ${reason} ${msg}" >> "$O/runs_index.txt"
}
export -f one
grep -vE '^\s*(#|$)' "$SPEC" | xargs -P "$P" -I{} bash -c 'one "$@"' _ {}
echo DONE; cat "$O/runs_index.txt"
