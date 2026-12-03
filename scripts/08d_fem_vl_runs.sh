#!/bin/bash
# P8 Model B experiment matrix (run inside one Slurm CPU job). Every run writes <tag>_<state>.txt or fails;
# failures are recorded in runs_index.txt and never replaced by other results.
set -uo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"
cd "$MIMDT_ROOT"
IN=$MIMDT_WORK/fem/vl; O=$MIMDT_WORK/fem/vl_runs/main; mkdir -p $O
IDX=$O/runs_index.txt; : > $IDX
img() { apptainer exec --env PYTHONPATH=$MIMDT_ROOT/src,MIMDT_ROOT=$MIMDT_ROOT,MIMDT_WORK=$MIMDT_WORK,VL_SUFFIX=${VL_SUFFIX:-} $SIF_IMG python "$@"; }
img scripts/08c_prepare_fem_inputs.py
run() { # tag playFor dir args...
  local tag=$1 T=$2 d=$3; shift 3
  local t0=$(date +%s.%N)
  timeout 3000 bash scripts/artisynth.sh run VLFemModel $T -dir $d -out $O -tag $tag "$@" > $O/$tag.stdout 2>&1
  local t1=$(date +%s.%N); local n=$(ls $O/${tag}_*.txt 2>/dev/null | grep -v _log | wc -l)
  local err=$(grep -m1 -o "[0-9]* inverted elements" $O/$tag.stdout || true)
  echo "$tag states=$n wall_s=$(echo "$t1-$t0" | bc) args=[$*] ${err:+FAILED:$err}" | tee -a $IDX
}
BASE="-c10 500 -kappa 1e7 -ktendon 2e5 -dt 0.002 -tramp 1.0"
# A) fixed pose (MRI pose, knee 0 deg): activation sweep
for a in 0.0 0.05 0.1 0.2 0.3 0.5 0.75 1.0; do run act_a$a 1.5 $IN -a $a $BASE; done
# B) parameter sensitivity at a=0.2
for c in 5000 20000; do run sens_c10_$c 1.5 $IN -a 0.2 -c10 $c -kappa 1e7 -ktendon 2e5 -dt 0.002 -tramp 1.0; done
run sens_kappa_1e8 1.5 $IN -a 0.2 -c10 500 -kappa 1e8 -ktendon 2e5 -dt 0.002 -tramp 1.0
for k in 5e4 1e6; do run sens_ktendon_$k 1.5 $IN -a 0.2 -c10 500 -kappa 1e7 -ktendon $k -dt 0.002 -tramp 1.0; done
# C/D) knee sweep 0 -> 90 deg over 6 s (quasi-static), passive and active
run knee_a0.0 7.5 $IN -a 0.0 $BASE -kneeMax 90 -tKnee 6
run knee_a0.2 7.5 $IN -a 0.2 $BASE -kneeMax 90 -tKnee 6
# E) contact with the femur (passive knee sweep)
run knee_a0.0_contact 7.5 $IN -a 0.0 $BASE -kneeMax 90 -tKnee 6 -contact 1
# F) mesh-resolution sensitivity (same surface, interior hmax 10 mm / 4 mm) at a=0.2
for h in 10 4; do
  export VL_SUFFIX=_h$h VL_HMAX=$h
  img scripts/08b_vl_volume_mesh.py > $O/mesh_h$h.log 2>&1 && cp $IN/patella_motion.txt $IN/femur_ground.obj $MIMDT_WORK/fem/vl_h$h/ \
    && run mesh_h${h}_a0.2 1.5 $MIMDT_WORK/fem/vl_h$h -a 0.2 $BASE
  unset VL_SUFFIX VL_HMAX
done
echo DONE
