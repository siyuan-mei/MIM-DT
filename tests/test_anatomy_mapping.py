from collections import Counter
from mimdt.anatomy import load_mapping, structures, eval_items


def test_reference_structure_counts_match_dataset_readme():
    s = structures()
    c = Counter(x.tissue for x in s)
    # readme: 13 bones, 4 cartilages, 5 ligaments, 42 muscles, 1 meniscus, 2 tendons (= 67)
    assert (c["bone"], c["cartilage"], c["ligament"], c["muscle"], c["meniscus"], c["tendon"]) == (13, 4, 5, 42, 1, 2)
    assert len(s) == 67


def test_primary_muscle_and_groups():
    ids = {x.canonical_id: x for x in load_mapping()}
    vl = ids["vastus_lateralis"]
    assert vl.musclemap_label == 7102 and vl.ref_labels == [7] and vl.opensim == "vaslat_r"
    g = ids["grp_edl_ehl"]
    assert g.mm_mapping == "many_to_one" and set(g.ref_labels) == {37, 38}
    ev = {x.canonical_id for x in eval_items()}
    assert "pelvis" not in ev and "plantaris" not in ev  # partial / no reference -> excluded
    mm = [x.musclemap_label for x in eval_items()]
    assert len(mm) == len(set(mm)), "each MuscleMap label evaluated once"
