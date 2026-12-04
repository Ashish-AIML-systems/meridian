"""Runtime environment inspection (GPU type / VRAM / precision support) and seeding.

The GPU is never assumed: everything here is read from the machine the code is running on.
Run directly for a report:  python -m src.utils.env
"""
from __future__ import annotations

import json
import platform
import random
import sys

import numpy as np
import torch


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def get_device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def bf16_native() -> bool:
    """True only for GPUs with hardware bf16 (Ampere or newer). torch.cuda.is_bf16_supported() also
    returns True for GPUs that merely emulate it (e.g. the Colab T4), which is slow and less reliable."""
    return torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8


def resolve_precision(requested: str, device: torch.device) -> str:
    """Return one of bf16 | fp16 | fp32. 'auto' picks bf16 where supported, else fp16 on CUDA."""
    requested = (requested or "auto").lower()
    if device.type != "cuda":
        if requested not in ("auto", "fp32"):
            print(f"[env] precision={requested} needs CUDA; falling back to fp32 on CPU.")
        return "fp32"
    bf16_ok = bf16_native()
    if requested == "auto":
        return "bf16" if bf16_ok else "fp16"
    if requested == "bf16" and not bf16_ok:
        print("[env] this GPU has no native bf16 (needs compute capability >= 8, e.g. A100/L4); "
              "PyTorch would only emulate it slowly. Using fp16 instead.")
        return "fp16"
    return requested


def autocast_context(precision: str, device: torch.device):
    """Autocast for bf16/fp16 on CUDA; a no-op context for fp32 / CPU."""
    import contextlib
    if device.type == "cuda" and precision in ("bf16", "fp16"):
        dtype = torch.bfloat16 if precision == "bf16" else torch.float16
        return torch.autocast(device_type="cuda", dtype=dtype)
    return contextlib.nullcontext()


def collect_env_info() -> dict:
    info: dict = {
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "torch": torch.__version__,
        "cuda_available": torch.cuda.is_available(),
    }
    try:
        import transformers
        info["transformers"] = transformers.__version__
    except Exception:  # pragma: no cover
        info["transformers"] = None
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        free, total = torch.cuda.mem_get_info(0)
        info.update({
            "gpu_name": props.name,
            "gpu_count": torch.cuda.device_count(),
            "vram_total_gb": round(total / 1024**3, 2),
            "vram_free_gb": round(free / 1024**3, 2),
            "compute_capability": f"{props.major}.{props.minor}",
            "cuda_version": torch.version.cuda,
            "bf16_native": bf16_native(),
        })
    else:
        info["gpu_name"] = None
    return info


def recommend_settings(info: dict) -> dict:
    """Starting-point suggestions only. Confirm with the smoke run's logged peak memory."""
    if not info.get("cuda_available"):
        return {"note": "No GPU detected. In Colab: Runtime > Change runtime type > select a GPU."}
    vram = info["vram_total_gb"]
    if vram >= 38:
        rec = {"batch_size": 16, "grad_accum": 2, "gradient_checkpointing": False}
    elif vram >= 20:
        rec = {"batch_size": 8, "grad_accum": 4, "gradient_checkpointing": False}
    elif vram >= 14:
        rec = {"batch_size": 4, "grad_accum": 8, "gradient_checkpointing": False}
    else:
        rec = {"batch_size": 2, "grad_accum": 16, "gradient_checkpointing": True}
    rec["note"] = ("Effective batch = batch_size * grad_accum pairs (32 in every row). "
                   "Starting values for max_len=512; lower batch_size or enable "
                   "gradient_checkpointing on OOM.")
    return rec


def torch_version_ok_for_bin_weights() -> bool:
    """microsoft/deberta-v3-base ships pytorch_model.bin; recent transformers need torch>=2.6 to load .bin."""
    try:
        major, minor = (int(x) for x in torch.__version__.split("+")[0].split(".")[:2])
    except ValueError:
        return True
    return (major, minor) >= (2, 6)


def main() -> None:
    info = collect_env_info()
    print(json.dumps(info, indent=2))
    print("\nSuggested starting settings:")
    print(json.dumps(recommend_settings(info), indent=2))
    if not torch_version_ok_for_bin_weights():
        print("\n[warn] torch < 2.6: loading pytorch_model.bin may be refused by transformers. "
              "Upgrade torch or load a safetensors copy of the model.")


if __name__ == "__main__":
    main()
