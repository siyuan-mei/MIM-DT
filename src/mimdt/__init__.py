"""MIM-DT: Multimodal Individualized Muscle Digital Twin (V1.0, training-free PoC)."""
from pathlib import Path
import os

__version__ = "1.0.0-dev"
ROOT = Path(os.environ.get("MIMDT_ROOT", Path(__file__).resolve().parents[2]))
