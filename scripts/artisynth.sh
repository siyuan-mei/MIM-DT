#!/bin/bash
# Compile MIM-DT ArtiSynth models and run one headless.
# Usage: bash scripts/artisynth.sh compile
#        bash scripts/artisynth.sh run <ModelClass> <playFor_s> [model args...]
set -euo pipefail
source "$(dirname "$0")/../env.sh"
CLS=${MIMDT_ARTI_CLASSES:-$MIMDT_WORK/artisynth_classes}
mkdir -p "$CLS"
case "$1" in
  compile)
    apptainer exec "$SIF_ARTI" bash -c "javac -nowarn -encoding UTF-8 -cp \$CLASSPATH -d $CLS $MIMDT_ROOT/src/artisynth/mimdt/*.java" ;;
  run)
    model=$2; T=$3; shift 3
    apptainer exec --env MIMDT_CLS=$CLS "$SIF_ARTI" bash -c \
      "export CLASSPATH=$CLS:\$CLASSPATH; cd \$TMPDIR 2>/dev/null || cd /tmp; java -Xmx${MIMDT_JAVA_MEM:-8g} -Djava.awt.headless=true --enable-native-access=ALL-UNNAMED artisynth.core.driver.Launcher -noGui -numSolverThreads ${MIMDT_SOLVER_THREADS:-4} -model mimdt.$model [ $* ] -playFor $T -exitOnBreak" ;;
esac
