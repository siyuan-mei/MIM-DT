#!/bin/bash
# P8 minimal ArtiSynth verification matrix (run inside a Slurm CPU job).
set -euo pipefail
source "${SLURM_SUBMIT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}/env.sh"
O=$MIMDT_WORK/fem/beam; mkdir -p $O
run() { bash $MIMDT_ROOT/scripts/artisynth.sh run MuscleBeamVerification 2.0 "$@" > /dev/null 2>&1 || echo "FAILED $*"; }
# 1) bulk-modulus / incompressibility sensitivity at a=0.5 isometric
for k in 5e5 1e7 1e8; do run -a 0.5 -bc isometric -kappa $k -out $O/kappa_${k}.txt; done
run -a 0.5 -bc isometric -kappa 1e7 -incomp nodal -out $O/kappa_1e7_nodal.txt
# 2) activation sweep, two boundary conditions (kappa=1e7 soft, element)
for a in 0.0 0.1 0.25 0.5 0.75 1.0; do
  run -a $a -bc isometric -kappa 1e7 -out $O/iso_a${a}.txt
  run -a $a -bc free -kappa 1e7 -out $O/free_a${a}.txt      # expected to fail for a>0 (unloaded shortening -> inversion)
  run -a $a -bc spring -kappa 1e7 -out $O/spring_a${a}.txt
done
# 3) mesh-resolution sensitivity
for r in 2 3 4 6; do run -a 0.5 -bc isometric -kappa 1e7 -res $r -out $O/res_${r}.txt; done
ls $O | wc -l
