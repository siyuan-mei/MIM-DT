#!/bin/bash
#SBATCH --job-name=mimdt-femdiag
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=24
#SBATCH --mem=64G
#SBATCH --time=04:00:00
#SBATCH --output=logs/slurm/mimdt-femdiag-%j.out
# E23-E25 FEM failure investigation runner. Usage: sbatch scripts/19_fem_diag_runs.sh configs/fem_runs/diag_<name>.txt [parallel=6]
# Spec lines: "<tag> <parent_run> <ModelClass> <playFor_s> <model args...>"; $W = $MIMDT_WORK, $FV = $W/fem/vl, $TR = $W/fem/traj,
# $DI = $W/fem/diag_v4/inputs (variant input directories). Output: $W/fem/diag_v4/<name>/ (isolated; never an existing run dir).
# Status per run in runs_index.txt: COMPLETED (log line "COMPLETED ..."), DIAG_ONLY (completed with -noAbort and inversions:
# never a result), FAILED (solver message kept). Failures are never replaced.
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
SPEC=$1; P=${2:-6}; NAME=$(basename "$SPEC" .txt)
export W=$MIMDT_WORK FV=$MIMDT_WORK/fem/vl TR=$MIMDT_WORK/fem/traj DI=$MIMDT_WORK/fem/diag_v4/inputs O=$MIMDT_WORK/fem/diag_v4/$NAME
export MIMDT_JAVA_MEM=${MIMDT_JAVA_MEM:-8g} MIMDT_SOLVER_THREADS=${MIMDT_SOLVER_THREADS:-4}
test ! -e "$O" || O=$MIMDT_WORK/fem/diag_v4/${NAME}__attempt_$(date +%Y%m%d-%H%M%S)_${SLURM_JOB_ID:-local}   # fresh attempt dir (E26)
export O MIMDT_ARTI_CLASSES=$O/classes   # per-matrix class dir: concurrent jobs never see a half-written .class file
mkdir -p "$O"; cp "$SPEC" "$O/spec.txt"; git rev-parse HEAD > "$O/git_commit.txt"; git status --porcelain src/artisynth > "$O/git_dirty_src.txt"
bash scripts/artisynth.sh compile
one() {
  local line="$1"; read -r tag parent cls T _ <<< "$line"; local args=$(echo "$line" | awk '{$1=""; $2=""; $3=""; $4=""; print}' | envsubst)
  local t0=$(date +%s)
  timeout 7200 bash scripts/artisynth.sh run "$cls" "$T" -dir "$FV" -out "$O" -tag "$tag" $args > "$O/$tag.stdout" 2>&1; local rc=$?
  local st=FAILED
  grep -q "^COMPLETED " "$O/${tag}_log.txt" 2>/dev/null && [ $rc -eq 0 ] && st=COMPLETED
  if [ "$st" = COMPLETED ] && [ "$cls" = VLFemTrajDiag ]; then   # trajectory outputs: strict reader (src/mimdt/fem_runs.py)
    local dir=$FV; local m=$(echo "$args" | grep -o -- '-dir [^ ]*' | tail -1 | cut -d' ' -f2); [ -n "$m" ] && dir=$m
    local chk=$(apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src $SIF_IMG python -c "
import sys
from mimdt.fem_runs import read_completed_run, RunError
d, tag, dirm = sys.argv[1:4]; n = sum(1 for l in open(dirm + '/nodes.txt') if l.strip())
try: read_completed_run(d, tag, n, mesh_dir=dirm); print('OK')
except (RunError, OSError) as e: print('REJECT', str(e)[:150])
" "$O" "$tag" "$dir" 2>&1 | tail -1)
    [ "$chk" = OK ] || { st=FAILED; echo "strict reader: $chk" >> "$O/$tag.stdout"; }
  fi
  grep -q "^COMPLETED_WITH_INVERSION" "$O/${tag}_log.txt" 2>/dev/null && st=DIAG_ONLY
  local msg=$(grep -m1 -E "inverted elements|Exception" "$O/$tag.stdout" | cut -c1-200)
  echo "$tag $st parent=$parent class=$cls wall_s=$(( $(date +%s) - t0 )) args=[$args] ${msg}" >> "$O/runs_index.txt"
}
export -f one
grep -vE '^\s*(#|$)' "$SPEC" | xargs -P "$P" -I{} bash -c 'one "$@"' _ {}
echo DONE; sed "s#$MIMDT_WORK#\$MIMDT_WORK#g" "$O/runs_index.txt"
