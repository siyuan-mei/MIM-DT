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
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
SPEC=$1; P=${2:-8}; NAME=$(basename "$SPEC" .txt)
export W=$MIMDT_WORK FV=$MIMDT_WORK/fem/vl TR=$MIMDT_WORK/fem/traj O=$MIMDT_WORK/fem/vl_traj/$NAME MIMDT_JAVA_MEM=${MIMDT_JAVA_MEM:-8g}
mkdir -p "$O"; cp "$SPEC" "$O/spec.txt"; git rev-parse HEAD > "$O/git_commit.txt"
bash scripts/artisynth.sh compile
one() {
  local line="$1"; local tag=$(echo "$line" | awk '{print $1}') T=$(echo "$line" | awk '{print $2}'); local args=$(echo "$line" | awk '{$1=""; $2=""; print}' | envsubst)
  local t0=$(date +%s)
  bash scripts/artisynth.sh run VLFemTrajectory "$T" -dir "$FV" -out "$O" -tag "$tag" $args > "$O/$tag.stdout" 2>&1
  local st=FAILED; grep -q COMPLETED "$O/${tag}_log.txt" 2>/dev/null && st=COMPLETED
  local msg=$(grep -m1 -E "inverted elements|Exception" "$O/$tag.stdout" | cut -c1-160)
  echo "$tag $st wall_s=$(( $(date +%s) - t0 )) args=[$args] ${msg}" >> "$O/runs_index.txt"
}
export -f one
grep -vE '^\s*(#|$)' "$SPEC" | xargs -P "$P" -I{} bash -c 'one "$@"' _ {}
echo DONE; cat "$O/runs_index.txt"
