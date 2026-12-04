"""One command to fetch everything a run needs: the HH-RLHF files and the DeBERTa-v3 weights + tokenizer.

    python -m src.utils.download --config configs/smoke.yaml

Datasets are written to <data_dir>/raw/. The model goes into the Hugging Face cache (HF_HOME), which on
Colab is wiped when the runtime resets; it is ~370 MB and re-downloads in about a minute.
"""
from __future__ import annotations

import argparse
import json

from huggingface_hub import snapshot_download

from src.data.load_dataset import download_raw
from src.utils.config import add_common_args, resolve_config

MODEL_FILES = ["config.json", "spm.model", "tokenizer_config.json", "pytorch_model.bin"]


def download_model(name: str) -> str:
    path = snapshot_download(repo_id=name, allow_patterns=MODEL_FILES)
    print(f"[model] {name} cached at {path}")
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_common_args(parser)
    cfg = resolve_config(parser.parse_args())
    d, m = cfg["data"], cfg["model"]

    manifest = download_raw(cfg["paths"]["data_dir"], d["hf_repo"], d["subsets"], d.get("hf_revision"))
    print("[data] rows:", json.dumps({k: v["rows"] for k, v in manifest["files"].items()}))
    print(f"[data] dataset commit: {manifest['commit_sha']}")

    download_model(m["name"])
    from src.models.reward_model import load_tokenizer  # imported late: pulls in torch/transformers
    tok = load_tokenizer(m["name"])
    sample = tok("Human: Hello there\n\nAssistant: Hi!", add_special_tokens=False)["input_ids"]
    print(f"[tokenizer] {type(tok).__name__} | CLS={tok.cls_token_id} SEP={tok.sep_token_id} PAD={tok.pad_token_id} "
          f"| sample tokens: {len(sample)}")


if __name__ == "__main__":
    main()
