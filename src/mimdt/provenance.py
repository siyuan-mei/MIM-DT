"""Provenance categories that propagate from raw data to the web demo."""
from enum import Enum


class Prov(str, Enum):
    IMAGE_DERIVED = "image_derived"            # computed directly from the subject's MRI
    PUBLISHED_REFERENCE = "published_reference"  # expert annotation shipped with the dataset
    MODEL_INFERRED = "model_inferred"          # pretrained network output (MuscleMap)
    ATLAS_PRIOR = "atlas_prior"                # generic template (e.g. Rajagopal) mapped to subject
    MEASURED_MOTION = "measured_motion"
    MEASURED_EMG = "measured_emg"
    CROSS_SUBJECT_TRANSFER = "cross_subject_transfer"
    SYNTHETIC_CONTROL = "synthetic_control"
    GEOMETRIC_DEFORMATION = "geometric_deformation"
    FEM_SIMULATION = "fem_simulation"
    UNVALIDATED_PREDICTION = "unvalidated_prediction"


class Evidence(str, Enum):
    A = "A_independent_validation"
    B = "B_numerical_verification"
    C = "C_unvalidated_or_illustrative"


def tag(*cats, evidence=None, note=""):
    d = {"provenance": [Prov(c).value for c in cats]}
    if evidence is not None:
        d["evidence"] = Evidence(evidence).value
    if note:
        d["note"] = note
    return d
