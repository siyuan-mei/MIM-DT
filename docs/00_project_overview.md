# 00 · Project overview

**MIM-DT V1.0** is a training-free proof of concept of an individualized muscle digital twin of one right lower
limb, centred on the vastus lateralis (VL).

## Pipeline that actually runs (files consumed → produced)
```
UM MRI (DICOM/NRRD/seg.nrrd/STL, CC0)
  └─01 ingest ──► NIfTI (RAS, voxel-exact) + layered reference labels + ingest report
      ├─02 MuscleMap v1.4 (H100) ──► label maps (native / degraded / in-phase)
      │   └─03 benchmark ──► segmentation_benchmark.csv, figures
      └─04 surfaces ──► reference + predicted VTP meshes, mesh_qa.csv
          └─05 similarity-ICP + TPS ──► registration.json, warped_muscle_points.json
              └─07 OpenSim 4.5 ──► personalized .osim, q_MRI, IK reproduction, motion FK (+OpenCap .mot)
                  ├─08b Gmsh tets + Laplace fibres ──► VL FEM inputs
                  │   └─08c/d ArtiSynth ──► FEM states (activation sweep, knee sweeps)
                  └─09 geometric model ──► deformed VL frames
UCI sEMG ──10──► excitation/activation (50 Hz)
06/11/12/13 ──► web/public/demo-data (GLB, PNG slices, JSON, int16/float32 bins, manifest) ──► Vite/Three.js site
```
Environments: `mimdt-imaging(-v2)`, `mimdt-opensim`, `mimdt-artisynth`, `mimdt-node`, `mimdt-playwright` (Apptainer).

## Documents
01 anatomy (RQ1) · 02 fusion & motion (RQ2) · 03 deformation (RQ3) · 04 validation (RQ4) · research_log ·
data_availability · environment_setup · literature_review · limitations_and_future_work · web_demo ·
implementation_status · interview_summary · roadmap.
