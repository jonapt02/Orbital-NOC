import os
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parent
INSTANCE_DIR = Path(os.environ.get("ORBITAL_INSTANCE_DIR", PROJECT_ROOT / "instance"))
VAULTS_DIR = Path(os.environ.get("ORBITAL_VAULTS_DIR", Path.home() / "Orbital-NOC" / "vaults"))
DATABASE_PATH = INSTANCE_DIR / "orbital_noc.db"
