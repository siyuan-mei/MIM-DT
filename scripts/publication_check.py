"""Pre-commit publication check: secrets, restricted data, oversized files.

Usage: python3 -I scripts/publication_check.py   (checks staged + untracked-not-ignored files)
Exit code 1 if any blocking issue is found.
"""
import re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_MB = 20
BLOCK_EXT = {".dcm", ".nii", ".nrrd", ".sif", ".zip", ".rar", ".pth", ".pt", ".ckpt", ".mp4", ".mov", ".c3d"}
SECRET_PATTERNS = [r"gh[pousr]_[A-Za-z0-9]{30,}", r"-----BEGIN [A-Z ]*PRIVATE KEY-----", r"AKIA[0-9A-Z]{16}",
                   r"(?i)password\s*[:=]\s*\S{6,}", r"Signature=[A-Za-z0-9%]{20,}"]
PRIVATE = [r"siyuan\.mei@fau\.de", r"iwi5070h", r"/home/hpc/", r"/home/woody/"]

files = subprocess.run(["git", "ls-files", "-c", "-o", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.split()
bad = []
for f in files:
    p = ROOT / f
    if not p.is_file():
        continue
    # exception: the homepage fallback video is a rendering of our own derived (CC0 meshes + derived joint angles) clip frames,
    # produced by scripts/web_capture_video.sh — not a source recording. Allowed only here and only if small.
    # V4: the Figure 1 paired video (scripts/23_figure1_job.sh) is likewise rendered from our own solver frames.
    # Homepage media (scripts/32_homepage_media.py): renders of our own solver frames and of the CC0 UM MRI slices/labels.
    if (f.startswith("web/public/demo-data/clips/") or f.startswith("web/public/demo-data/figure1/")
            or f.startswith("web/public/media/figure1/")) and p.suffix.lower() in (".mp4", ".webm") and p.stat().st_size < 2 * 2**20:
        pass
    elif p.suffix.lower() in BLOCK_EXT or f.endswith(".nii.gz"):
        bad.append(f"restricted/binary data type: {f}")
    mb = p.stat().st_size / 2**20
    if mb > MAX_MB:
        bad.append(f"oversized ({mb:.1f} MB): {f}")
    if p.suffix.lower() in {".png", ".jpg", ".webp", ".glb", ".bin", ".ico"}:
        continue
    try:
        txt = p.read_text(errors="ignore")
    except Exception:
        continue
    for pat in SECRET_PATTERNS:
        if re.search(pat, txt):
            bad.append(f"possible secret ({pat}) in {f}")
    if f != "scripts/publication_check.py":
        for pat in PRIVATE:
            if re.search(pat, txt):
                bad.append(f"private path/identifier ({pat}) in {f}")
print(f"checked {len(files)} files")
for b in bad:
    print("BLOCK:", b)
sys.exit(1 if bad else 0)
