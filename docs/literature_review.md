# Literature review (implementation-driven; all DOIs verified via Crossref on 2026-12-03)

| Problem in MIM-DT | Reference | What it contributes here |
|---|---|---|
| Pretrained muscle segmentation | McKay et al., *J Imaging* 2024, doi:10.3390/jimaging10110262 (MuscleMap) | Model + labels used for automatic anatomy |
| Expert reference geometry practice | Andreassen et al., *Sci Data* 2023, doi:10.1038/s41597-022-01905-2 | Segmentation protocol cited by the UM dataset; backup dataset (Visible Human) |
| Label → surface | Lorensen & Cline 1987, doi:10.1145/37402.37422; Schroeder et al. 2015, doi:10.1109/LDAV.2015.7348069 | Isosurface definition; Flying Edges implementation used |
| Rigid/similarity registration | Besl & McKay 1992, doi:10.1109/34.121791; Umeyama 1991, doi:10.1109/34.88573 | ICP and closed-form similarity |
| Non-rigid personalization | Bookstein 1989, doi:10.1109/34.24792; Stansfield et al. 2026, doi:10.1371/journal.pcbi.1014073 | TPS warping of generic attachments to MRI bones (worked example: Rajagopal template) |
| Musculoskeletal modelling | Delp et al. 2007, doi:10.1109/TBME.2007.901024; Seth et al. 2018, doi:10.1371/journal.pcbi.1006223; Rajagopal et al. 2016, doi:10.1109/TBME.2016.2586891 | OpenSim and the functional template (paths, wrapping, patellofemoral coupling) |
| Video-based motion | Uhlrich et al. 2023, doi:10.1371/journal.pcbi.1011462 (OpenCap) | Processed squat trial and IK setup |
| sEMG processing | De Luca 1997, doi:10.1123/jab.13.2.135 | Band-pass/rectify/envelope practice and pitfalls |
| Activation dynamics | Zajac 1989 (*Crit Rev Biomed Eng* 17:359–411); Thelen 2003, doi:10.1115/1.1531112 | First-order dynamics, τ = 15/50 ms |
| EMG-driven force (future) | Sartori et al. 2012, doi:10.1371/journal.pone.0052618; Pizzolato et al. 2015 (CEINMS), doi:10.1016/j.jbiomech.2015.09.021 | Calibration path from activation to force |
| Muscle constitutive model | Blemker et al. 2005, doi:10.1016/j.jbiomech.2004.04.009 | Active/passive fibre material (ArtiSynth `BlemkerMuscle`) |
| Fibre architecture without DTI | Choi & Blemker 2013, doi:10.1371/journal.pone.0077576 | Laplacian vector-field fibre prior |
| Multibody–FEM simulation | Lloyd et al. 2012, doi:10.1007/8415_2012_126 (ArtiSynth) | FEM platform used |
| Tetrahedral meshing | Geuzaine & Remacle 2009, doi:10.1002/nme.2579 (Gmsh) | VL volume mesh |
| Image-driven anatomical simulation (USC) | Wang et al. 2019, doi:10.1145/3306346.3322983; Wang et al. 2021, doi:10.1145/3443703 | Personalized anatomy from MRI; motivates multi-pose imaging |
| Visible-Human muscle simulation | Teran et al. 2005, doi:10.1109/TVCG.2005.42 | Image → FEM muscle pipeline precedent |
| Computational phantoms | Segars et al. 2010, doi:10.1118/1.3480985 (XCAT) | Whole-body phantom approach (not needed for one-limb V1.0) |
| On-body simulation visualization | Yu et al. 2024, doi:10.1109/MCG.2024.3494598 (PerSiVal) | Precedent for visualizing personalized simulations to users |
| Data-driven soft tissue / surrogates | Loper et al. 2015, doi:10.1145/2816795.2818013 (SMPL); Pons-Moll et al. 2015, doi:10.1145/2766993 (Dyna) | Learned shape/soft-tissue models → future FEM-supervised surrogate |
