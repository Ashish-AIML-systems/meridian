"""Download raw Anthropic HH-RLHF files from the Hugging Face Hub into data/raw/.

We fetch the per-subset `*.jsonl.gz` files directly with `huggingface_hub` (no loading script, no
dependency on `datasets` version quirks) and unpack them to plain JSONL. A manifest records the
dataset commit SHA so the exact data version is known.

    python -m src.data.load_dataset --config configs/smoke.yaml
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
from pathlib import Path

from src.utils.config import add_common_args, resolve_config

SPLITS = ("train", "test")
HELPFUL_SUBSETS = ("helpful-base", "helpful-online", "helpful-rejection-sampled")


def raw_path(data_dir: str | Path, subset: str, split: str) -> Path:
    return Path(data_dir) / "raw" / "hh-rlhf" / subset / f"{split}.jsonl"


def download_raw(data_dir: str | Path, repo: str, subsets: list[str], revision: str | None = None) -> dict:
    """Download + unpack the given subsets. Idempotent: existing unpacked files are kept."""
    from huggingface_hub import HfApi, hf_hub_download

    for s in subsets:
        if s not in HELPFUL_SUBSETS:
            raise ValueError(f"Unsupported subset {s!r}. This project uses helpfulness subsets: {HELPFUL_SUBSETS}")

    sha = HfApi().dataset_info(repo, revision=revision).sha
    manifest = {"repo": repo, "revision_requested": revision, "commit_sha": sha, "files": {}}
    for subset in subsets:
        for split in SPLITS:
            out = raw_path(data_dir, subset, split)
            if not out.exists():
                out.parent.mkdir(parents=True, exist_ok=True)
                gz = hf_hub_download(repo_id=repo, repo_type="dataset",
                                     filename=f"{subset}/{split}.jsonl.gz", revision=sha)
                with gzip.open(gz, "rb") as fin, open(out, "wb") as fout:
                    shutil.copyfileobj(fin, fout)
                print(f"[data] downloaded {subset}/{split} -> {out}")
            else:
                print(f"[data] already present: {out}")
            manifest["files"][f"{subset}/{split}"] = {"path": str(out), "rows": _count_lines(out)}

    manifest_path = Path(data_dir) / "raw" / "hh-rlhf" / "manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    return manifest


def _count_lines(path: Path) -> int:
    with open(path, "rb") as f:
        return sum(1 for _ in f)


def read_raw(data_dir: str | Path, subset: str, split: str) -> list[dict]:
    """Return raw rows [{'chosen': str, 'rejected': str}, ...] with a stable row index."""
    path = raw_path(data_dir, subset, split)
    if not path.exists():
        raise FileNotFoundError(f"{path} missing. Run: python -m src.data.load_dataset --config <config>")
    rows = []
    with open(path, "r", encoding="utf-8") as f:
        for i, line in enumerate(f):
            obj = json.loads(line)
            rows.append({"subset": subset, "split": split, "idx": i,
                         "chosen": obj["chosen"], "rejected": obj["rejected"]})
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    add_common_args(parser)
    cfg = resolve_config(parser.parse_args())
    d = cfg["data"]
    manifest = download_raw(cfg["paths"]["data_dir"], d["hf_repo"], d["subsets"], d.get("hf_revision"))
    print(json.dumps({k: v["rows"] for k, v in manifest["files"].items()}, indent=2))
    print(f"[data] dataset commit: {manifest['commit_sha']}")


if __name__ == "__main__":
    main()
