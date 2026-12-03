#!/bin/bash
#SBATCH --job-name=mimdt-mesh-h3
#SBATCH --partition=preempt_cpu
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --time=00:30:00
#SBATCH --output=logs/slurm/mimdt-mesh-h3-%j.out
# E24 mesh reference: same VL surface (1502 vertices, not remeshed), interior hmax 3 mm, same attachment/fibre construction
# (scripts/08b_vl_volume_mesh.py). Writes the NEW dir $MIMDT_WORK/fem/vl_h3; the mesh report goes to results/fem_diag/.
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh" >/dev/null; cd "$MIMDT_ROOT"; ls "$MIMDT_WORK" >/dev/null
H=${1:-3}; test ! -e $MIMDT_WORK/fem/vl_h$H || { echo "vl_h$H exists, refusing to overwrite"; exit 1; }
apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_ROOT=$MIMDT_ROOT,MIMDT_WORK=$MIMDT_WORK,VL_SUFFIX=_h$H,VL_HMAX=$H $SIF_IMG python scripts/08b_vl_volume_mesh.py > $TMPDIR/mesh.log 2>&1
cp $MIMDT_WORK/fem/vl/{patella_motion.txt,femur_ground.obj,vi_ground.obj} $MIMDT_WORK/fem/vl_h$H/
mv results/deformation/vl_volume_mesh_h$H.json results/fem_diag/vl_volume_mesh_h$H.json
tail -5 $TMPDIR/mesh.log; wc -l $MIMDT_WORK/fem/vl_h$H/{nodes,elems}.txt
