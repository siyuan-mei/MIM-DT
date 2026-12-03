# Environment setup and reproduction (Helma, NHR@FAU)

## Constraints found
- `/hnvme` workspace inode quota nearly exhausted → only single-file SIF images and zipped raw data there;
  extracted data, clones, caches, `node_modules`, heavy intermediates in `$WORK/mimdt` (`MIMDT_WORK`).
- `$WORK` is **not mounted on h100 nodes** → GPU jobs stage `models/mimdt/musclemap_35a2138_weights_v1.4.tar` into `$TMPDIR`.
- Writes from Vite to the NFS `$WORK` hang → web builds write to node-local `$TMPDIR` (`MIMDT_DIST`).
- No host pip/java/node; no root. Containers built on the frontend with `apptainer build` (fakeroot), RRZE DockerHub mirror.

## Images (`environments/`)
| Image | Contents | Notes |
|---|---|---|
| mimdt-imaging-v2.sif | Python 3.11.9, torch 2.4.1+cu121, MONAI 1.3.2, numpy 1.24.4, VTK 9.3.1, PyVista 0.44.2, gmsh 4.13.1, SimpleITK 2.4.0, nibabel 5.2.1, pynrrd 1.1.1, trimesh 4.5.3, dcm2niix v1.0.20250505, xvfb | v1 (no xvfb) produced P1–P3 results; identical pins |
| mimdt-opensim.sif | OpenSim 4.5.2 (conda, opensim-org), Python 3.11.18 | built with `--ignore-fakeroot-command` |
| mimdt-artisynth.sif | OpenJDK 17, artisynth_core 0c5c573 (Pardiso, TetGen JNI) | headless `-noGui` |
| mimdt-node.sif / mimdt-playwright.sif | Node 20.18.1 / Playwright 1.49.1 (Chromium) | web build / e2e |
Build: `MIMDT_ENV_DIR=… bash environments/build_containers.sh imaging|opensim|artisynth|node|playwright` (SHA-256 stored next to each SIF).

## Run order
```bash
source env.sh
sbatch slurm/cpu.sbatch img scripts/01_ingest_um.py
sbatch slurm/gpu.sbatch scripts/02_musclemap_infer.py
sbatch slurm/cpu.sbatch img scripts/03_benchmark_segmentation.py
sbatch --cpus-per-task=32 slurm/cpu.sbatch img scripts/04_reconstruct_meshes.py
sbatch slurm/cpu.sbatch img scripts/05_register_bones_tps.py
sbatch slurm/cpu.sbatch osim scripts/07_opensim_personalize_motion.py
sbatch slurm/cpu.sbatch img scripts/08b_vl_volume_mesh.py
bash scripts/artisynth.sh compile
sbatch --partition=preempt_cpu --cpus-per-task=8 --wrap="bash scripts/08a_fem_beam_verification.sh"
sbatch --partition=preempt_cpu --cpus-per-task=16 --time=04:00:00 --wrap="bash scripts/08d_fem_vl_runs.sh"
sbatch slurm/cpu.sbatch img scripts/09_geometric_deformation.py
sbatch slurm/cpu.sbatch img scripts/10_emg_activation.py
sbatch scripts/run_export_phase.sh          # 06, 11, 13 (xvfb), 12
sbatch scripts/web_test_job.sh              # vitest, build, Playwright e2e + screenshots, offline package
```
Raw data download: Dataverse file ids 593–596 (`https://researchdata.um.edu.my/api/access/datafile/<id>`), OpenCap
public API, UCI static archive; checksums in `data/manifest.json`. Unit tests: `apptainer exec $SIF_IMG python -m pytest -q tests`.
