"""Bundle the project code into dist/preferencelab_colab.zip for upload to Google Drive / Colab.

    python colab/make_zip.py

Only code and configs are bundled (no data, results, caches or checkpoints). Entries use forward
slashes so the archive unpacks correctly on Colab's Linux runtime (PowerShell's Compress-Archive
does not guarantee that).
"""
from __future__ import annotations

import hashlib
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "preferencelab_colab.zip"
INCLUDE_DIRS = ["src", "configs", "tests"]
INCLUDE_FILES = ["requirements.txt", "README.md", "pytest.ini"]
SKIP_PARTS = {"__pycache__", ".pytest_cache", ".ipynb_checkpoints"}


def main() -> None:
    OUT.parent.mkdir(exist_ok=True)
    files: list[Path] = []
    for d in INCLUDE_DIRS:
        files += [p for p in (ROOT / d).rglob("*") if p.is_file() and not (SKIP_PARTS & set(p.parts))
                  and p.suffix != ".pyc"]
    files += [ROOT / f for f in INCLUDE_FILES if (ROOT / f).exists()]
    files = sorted(files)
    digest = hashlib.sha1()
    for p in files:
        digest.update(p.relative_to(ROOT).as_posix().encode())
        digest.update(p.read_bytes())
    # BUILD.txt lets the Colab notebook print which code version is actually running (a stale zip on Drive is easy to miss).
    build = f"build {digest.hexdigest()[:10]} | packed {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC | {len(files)} files\n"
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for p in files:
            z.write(p, arcname=p.relative_to(ROOT).as_posix())
        z.writestr("BUILD.txt", build)
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB, {len(files)} files) | {build.strip()}")


if __name__ == "__main__":
    main()
