# Source this file:  source env.sh   (portable; override variables before sourcing)
# Keeps every MIM-DT path relative to MIMDT_ROOT and keeps inode-heavy caches off /hnvme.
export MIMDT_ROOT=${MIMDT_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}
export MIMDT_DATA=${MIMDT_DATA:-$MIMDT_ROOT/../../dataset}          # versioned raw datasets (read-only)
export MIMDT_MODELS=${MIMDT_MODELS:-$MIMDT_ROOT/../../models/mimdt}  # pinned code+weights archives (few inodes)
export MIMDT_ENV_DIR=${MIMDT_ENV_DIR:-$MIMDT_ROOT/../../envs/mimdt} # SIF images
export MIMDT_WORK=${MIMDT_WORK:-${WORK:-$MIMDT_ROOT/work}/mimdt}    # extracted data, externals, heavy intermediates
export MIMDT_EXTERNAL=${MIMDT_EXTERNAL:-$MIMDT_WORK/external}
export SIF_IMG=$MIMDT_ENV_DIR/mimdt-imaging-v2.sif   # v2 = v1 + xvfb (identical Python pins); v1 produced the 2026-12-03 P1-P3 results
export SIF_OSIM=$MIMDT_ENV_DIR/mimdt-opensim.sif
export SIF_ARTI=$MIMDT_ENV_DIR/mimdt-artisynth.sif
export SIF_NODE=$MIMDT_ENV_DIR/mimdt-node.sif
export SIF_PW=$MIMDT_ENV_DIR/mimdt-playwright.sif
export PIP_CACHE_DIR=$MIMDT_WORK/cache/pip XDG_CACHE_HOME=$MIMDT_WORK/cache \
       HF_HOME=$MIMDT_WORK/cache/hf TORCH_HOME=$MIMDT_WORK/cache/torch \
       npm_config_cache=$MIMDT_WORK/cache/npm MPLCONFIGDIR=$MIMDT_WORK/cache/mpl
# run python inside a container:  mimdt_py img|osim script.py args...
mimdt_py() {
  local which=$1; shift
  local sif=$SIF_IMG; [ "$which" = osim ] && sif=$SIF_OSIM
  apptainer exec --nv --env PYTHONPATH=$MIMDT_ROOT/src "$sif" python "$@"
}
