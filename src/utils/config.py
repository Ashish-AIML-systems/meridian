"""YAML config loading with a simple `base:` inheritance and dotted CLI overrides."""
from __future__ import annotations

import copy
import re
from pathlib import Path
from typing import Any

import yaml


def _deep_merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _deep_merge(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def load_config(path: str | Path) -> dict:
    """Load a YAML config. If it has a `base:` key, that file (relative to it) is loaded first."""
    path = Path(path)
    with open(path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}
    base_ref = cfg.pop("base", None)
    if base_ref:
        base_cfg = load_config(path.parent / base_ref)
        cfg = _deep_merge(base_cfg, cfg)
    return cfg


_SCI_FLOAT = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)[eE][+-]?\d+$")


def _parse_value(raw: str) -> Any:
    """YAML-parse an override value. PyYAML (YAML 1.1) reads `1e-5` / `2e-5` (no dot) as a *string*, which then
    crashes the optimizer; treat scientific notation as a float."""
    value = yaml.safe_load(raw)
    if isinstance(value, str) and _SCI_FLOAT.match(value.strip()):
        return float(value)
    return value


def apply_overrides(cfg: dict, overrides: list[str] | None) -> dict:
    """Apply `a.b.c=value` overrides; values are parsed as YAML (so 3000 -> int, true -> bool, 1e-5 -> float)."""
    cfg = copy.deepcopy(cfg)
    for item in overrides or []:
        if "=" not in item:
            raise ValueError(f"Override must look like key.sub=value, got: {item!r}")
        key, raw = item.split("=", 1)
        value: Any = _parse_value(raw)
        node = cfg
        parts = key.split(".")
        for part in parts[:-1]:
            node = node.setdefault(part, {})
        node[parts[-1]] = value
    return cfg


def add_common_args(parser) -> None:
    parser.add_argument("--config", required=True, help="Path to a preset YAML, e.g. configs/smoke.yaml")
    parser.add_argument("--set", dest="overrides", nargs="*", default=[],
                        help="Overrides like data.train_pairs=500 train.batch_size=2")
    parser.add_argument("--data-dir", default=None, help="Override paths.data_dir")
    parser.add_argument("--output-root", default=None, help="Override paths.output_root (e.g. a Drive folder)")


def resolve_config(args) -> dict:
    cfg = load_config(args.config)
    cfg = apply_overrides(cfg, args.overrides)
    if args.data_dir:
        cfg["paths"]["data_dir"] = args.data_dir
    if args.output_root:
        cfg["paths"]["output_root"] = args.output_root
    if not cfg.get("run_name"):
        raise ValueError("Config must define run_name")
    return cfg
