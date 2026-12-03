# MIM-DT — Multimodal Individualized Muscle Digital Twin

**Design of an Individualized Muscle Digital Twin System Based on Multimodal Data Fusion**
(基于多模态数据融合的个体化肌肉数字孪生系统设计)

**V1.0 — training-free proof of concept** · work in progress · interactive demo (after first deployment):
<https://siyuan-mei.github.io/MIM-DT/>

> Status is tracked in [`docs/implementation_status.md`](docs/implementation_status.md) and the
> experiment-by-experiment [`docs/research_log.md`](docs/research_log.md). Nothing in this README is
> claimed before it has been executed and verified.

## Scope (V1.0)
One real right-lower-limb MRI case (Universiti Malaya, CC0) → pretrained MuscleMap segmentation and
benchmark against the published expert segmentation → 3-D anatomical reconstruction → OpenSim
functional personalization → video-derived motion (OpenCap, *different subject*) → measured sEMG →
activation (UCI dataset, *different subject*) → geometric and ArtiSynth FEM deformation of the
vastus lateralis → static interactive web demo. No neural network is trained.

## License
Publicly viewable source, **All Rights Reserved** (see [`LICENSE`](LICENSE)); third-party components
keep their own licenses ([`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)).
