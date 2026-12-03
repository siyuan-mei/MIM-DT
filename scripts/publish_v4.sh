#!/bin/bash
#SBATCH --job-name=mimdt-publish
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --time=01:30:00
#SBATCH --output=logs/slurm/mimdt-publish-%j.out
# V4 publication entry point: rebuild every web artefact that depends on SELECTED, IMMUTABLE solver runs, without rerunning
# the solver (e.g. after a caption or figure change). Order: [optional clip re-export] -> paired anchor (strict pairing checks)
# -> Figure 1 panels + paired video -> evidence/gate numbers -> static first-paint text -> plan -> Exp Logs -> build, unit +
# e2e tests, offline package + e2e on the extracted archive. Any failed check stops the job; review `git diff` before commit.
#   CLIPS=1 sbatch scripts/publish_v4.sh   # also re-export the homepage clips from configs/clips.json (needs $MIMDT_WORK runs)
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" > /dev/null
echo "== source $(git rev-parse --short HEAD) $(git diff --quiet || echo '+uncommitted')"
if [ "${CLIPS:-0}" = 1 ]; then
  apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_WORK=$MIMDT_WORK $SIF_IMG python scripts/18_fem_trajectory_analysis.py --clips configs/clips.json
  apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_WORK=$MIMDT_WORK $SIF_IMG python -m pytest -q tests/test_fem_export.py
fi
python3 scripts/22_paired_anchor.py                      # strict pairing: identical time/knee arrays, same mesh, proper rotation
SLURM_SUBMIT_DIR=$MIMDT_ROOT bash scripts/23_figure1_job.sh
python3 scripts/25_export_evidence.py && python3 scripts/26_sync_static_home.py
python3 scripts/15_project_planning.py > /dev/null && python3 scripts/17_export_exp_logs.py --check
SLURM_SUBMIT_DIR=$MIMDT_ROOT bash scripts/web_test_job.sh
python3 scripts/publication_check.py
echo "== publication bundle validated; review git diff, then commit and push (Pages deploys main)"
