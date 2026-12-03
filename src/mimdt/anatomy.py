"""Anatomical mapping table (configs/anatomy_mapping.csv) access."""
import csv
from dataclasses import dataclass, field
from . import ROOT

TISSUE_COLORS = {  # display colours (sRGB hex) by tissue category
    "bone": "#e8dcc4", "muscle": "#b5483f", "tendon": "#f2efe6", "ligament": "#d8c7a0",
    "cartilage": "#7fb3c8", "meniscus": "#8fb98f",
}


@dataclass
class Structure:
    canonical_id: str
    role: str
    name: str
    tissue: str
    side: str
    ref_labels: list = field(default_factory=list)   # ints in Segmentation-label.nrrd
    ref_segments: list = field(default_factory=list)  # names in Segmentation.seg.nrrd
    musclemap_label: int | None = None
    opensim: str = ""
    mm_mapping: str = ""
    mm_confidence: str = ""
    notes: str = ""

    @property
    def evaluable(self) -> bool:
        return self.mm_mapping in ("one_to_one", "many_to_one") and bool(self.ref_segments)


def load_mapping(path=None) -> list[Structure]:
    path = path or ROOT / "configs" / "anatomy_mapping.csv"
    out = []
    with open(path) as f:
        for r in csv.DictReader(f):
            out.append(Structure(
                canonical_id=r["canonical_id"], role=r["role"], name=r["name"], tissue=r["tissue"], side=r["side"],
                ref_labels=[int(x) for x in r["ref_label"].split("|") if x],
                ref_segments=[x for x in r["ref_segment"].split("|") if x],
                musclemap_label=int(r["musclemap_label"]) if r["musclemap_label"] else None,
                opensim=r["opensim"], mm_mapping=r["mm_mapping"], mm_confidence=r["mm_confidence"],
                notes=r["notes"]))
    ids = [s.canonical_id for s in out]
    assert len(ids) == len(set(ids)), "duplicate canonical ids"
    return out


def structures(structs=None) -> list[Structure]:
    """Reference anatomical structures (one per published segment; excludes eval groups)."""
    return [s for s in (structs or load_mapping()) if s.role == "structure" and s.ref_segments]


def eval_items(structs=None) -> list[Structure]:
    """Rows evaluated against MuscleMap (one-to-one structures and many-to-one groups)."""
    return [s for s in (structs or load_mapping()) if s.evaluable]


def by_id(structs=None) -> dict:
    return {s.canonical_id: s for s in (structs or load_mapping())}
