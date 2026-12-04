"""Turn raw HH-RLHF rows into prompt / chosen / rejected splits with prompt-level separation.

Steps (every filter is counted in meta.json; the original chosen/rejected labels are never flipped):
  1. Split each conversation at its final "\\n\\nAssistant:" into (prompt, final response).
  2. Drop rows that cannot be parsed, whose chosen/rejected prompts differ, whose response is empty,
     or whose chosen and rejected responses are identical.
  3. Test = the official test split. Any train prompt that also occurs in test is removed from the pool.
  4. Remaining train prompts are grouped (normalized text), shuffled with `split_seed`, and assigned
     whole-group to val first, then train. Because the order depends only on the seed and pool, the
     3k / 10k / 30k train sets are nested and val is identical across presets.

    python -m src.data.preprocess --config configs/smoke.yaml
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import statistics
from collections import defaultdict
from pathlib import Path

from src.data.load_dataset import download_raw, raw_path, read_raw
from src.utils.config import add_common_args, resolve_config

ASSISTANT_TAG = "\n\nAssistant:"


def split_final_response(text: str) -> tuple[str, str] | None:
    """Split a conversation into (context before the last assistant turn, final assistant response)."""
    idx = text.rfind(ASSISTANT_TAG)
    if idx < 0:
        return None
    prompt = text[:idx].strip()
    response = text[idx + len(ASSISTANT_TAG):].strip()
    return prompt, response


def normalize_prompt(prompt: str) -> str:
    return " ".join(prompt.split()).lower()


def group_key(prompt: str) -> str:
    return hashlib.sha1(normalize_prompt(prompt).encode("utf-8")).hexdigest()[:16]


def parse_rows(rows: list[dict], stats: dict) -> list[dict]:
    """Parse + filter raw rows into pair dicts. Updates `stats` counters in place."""
    out = []
    for r in rows:
        stats["raw"] += 1
        c = split_final_response(r["chosen"])
        j = split_final_response(r["rejected"])
        if c is None or j is None:
            stats["dropped_unparseable"] += 1
            continue
        (p_c, resp_c), (p_r, resp_r) = c, j
        if normalize_prompt(p_c) != normalize_prompt(p_r):
            stats["dropped_prompt_mismatch"] += 1
            continue
        if not p_c or not resp_c or not resp_r:
            stats["dropped_empty"] += 1
            continue
        if resp_c == resp_r:
            stats["dropped_identical_responses"] += 1
            continue
        out.append({
            "id": f"{r['subset']}/{r['split']}/{r['idx']}",
            "subset": r["subset"],
            "group": group_key(p_c),
            "prompt": p_c,
            "chosen": resp_c,
            "rejected": resp_r,
        })
        stats["kept"] += 1
    return out


def _new_stats() -> dict:
    return defaultdict(int)


def split_pool(pool: list[dict], val_pairs: int, train_pairs: int, seed: int) -> tuple[list[dict], list[dict], dict]:
    """Group-level split of `pool` into (train, val). Whole prompt groups never straddle splits."""
    groups: dict[str, list[dict]] = defaultdict(list)
    for row in pool:
        groups[row["group"]].append(row)
    keys = sorted(groups)
    random.Random(seed).shuffle(keys)

    need = val_pairs + train_pairs
    if len(pool) < need:
        raise ValueError(f"Pool has only {len(pool)} usable pairs but val+train needs {need}. "
                         f"Add subsets in data.subsets or lower data.train_pairs.")

    val: list[dict] = []
    train: list[dict] = []
    for key in keys:
        rows = groups[key]
        if len(val) < val_pairs:
            val.extend(rows)
        elif len(train) < train_pairs:
            train.extend(rows)
        else:
            break
    val, train = val[:val_pairs], train[:train_pairs]  # trim last group; trimmed rows are dropped, not reused
    info = {"unique_prompts_in_pool": len(keys), "pool_pairs": len(pool)}
    return train, val, info


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def _split_summary(rows: list[dict]) -> dict:
    n = len(rows)
    if n == 0:
        return {"pairs": 0}
    chosen_longer = sum(len(r["chosen"]) > len(r["rejected"]) for r in rows) / n
    return {
        "pairs": n,
        "unique_prompts": len({r["group"] for r in rows}),
        "median_chars_chosen": statistics.median(len(r["chosen"]) for r in rows),
        "median_chars_rejected": statistics.median(len(r["rejected"]) for r in rows),
        # How often the chosen response is the longer one: a data-level hint of length bias.
        "frac_chosen_longer_chars": round(chosen_longer, 4),
    }


def processed_is_current(cfg: dict, proc_dir: Path) -> bool:
    """True if proc_dir holds splits made with the same data settings as `cfg` (else they are stale)."""
    meta_path = Path(proc_dir) / "meta.json"
    if not meta_path.exists() or not all((Path(proc_dir) / f"{s}.jsonl").exists() for s in ("train", "val", "test")):
        return False
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    d = cfg["data"]
    return (meta["split"]["requested"] == {k: d.get(k) for k in ("train_pairs", "val_pairs", "test_pairs")}
            and meta["split"]["split_seed"] == d["split_seed"]
            and meta["dataset"]["subsets"] == d["subsets"]
            and meta["dataset"]["revision_requested"] == d.get("hf_revision"))


def prepare(cfg: dict) -> dict:
    d = cfg["data"]
    data_dir = Path(cfg["paths"]["data_dir"])
    subsets = d["subsets"]

    # Make sure raw files exist (downloads only what is missing).
    if not all(raw_path(data_dir, s, sp).exists() for s in subsets for sp in ("train", "test")):
        download_raw(data_dir, d["hf_repo"], subsets, d.get("hf_revision"))
    manifest_file = data_dir / "raw" / "hh-rlhf" / "manifest.json"
    manifest = json.loads(manifest_file.read_text(encoding="utf-8")) if manifest_file.exists() else {}

    filter_stats = {"train_pool": _new_stats(), "test": _new_stats()}
    train_pool: list[dict] = []
    test_all: list[dict] = []
    for s in subsets:
        train_pool += parse_rows(read_raw(data_dir, s, "train"), filter_stats["train_pool"])
        test_all += parse_rows(read_raw(data_dir, s, "test"), filter_stats["test"])

    # Leakage guard: no prompt may appear in both the test set and the training pool.
    test_groups = {r["group"] for r in test_all}
    before = len(train_pool)
    train_pool = [r for r in train_pool if r["group"] not in test_groups]
    removed_for_test_overlap = before - len(train_pool)

    train, val, pool_info = split_pool(train_pool, d["val_pairs"], d["train_pairs"], d["split_seed"])

    test = test_all
    if d.get("test_pairs"):
        rng = random.Random(d["split_seed"])
        test = rng.sample(test_all, min(d["test_pairs"], len(test_all)))

    # Hard checks: splits must be prompt-disjoint.
    g_train, g_val, g_test = ({r["group"] for r in x} for x in (train, val, test))
    assert not (g_train & g_val), "train/val prompt overlap"
    assert not (g_train & g_test), "train/test prompt overlap"
    assert not (g_val & g_test), "val/test prompt overlap"

    out_dir = data_dir / "processed" / cfg["run_name"]
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, rows in (("train", train), ("val", val), ("test", test)):
        _write_jsonl(out_dir / f"{name}.jsonl", rows)

    meta = {
        "run_name": cfg["run_name"],
        "dataset": {"repo": d["hf_repo"], "subsets": subsets,
                    "commit_sha": manifest.get("commit_sha"), "revision_requested": d.get("hf_revision")},
        "split": {"method": "whole-prompt groups (normalized text), seeded shuffle; val first then train; test = official test",
                  "split_seed": d["split_seed"], "requested": {k: d.get(k) for k in ("train_pairs", "val_pairs", "test_pairs")}},
        "filtering": {k: dict(v) for k, v in filter_stats.items()},
        "removed_train_pool_rows_overlapping_test_prompts": removed_for_test_overlap,
        "pool": pool_info,
        "splits": {"train": _split_summary(train), "val": _split_summary(val), "test": _split_summary(test)},
        "note": "Exact-match (normalized) prompt grouping only; near-duplicate prompts are not detected.",
    }
    with open(out_dir / "meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"[data] wrote {out_dir}")
    print(json.dumps({k: meta["splits"][k]["pairs"] for k in meta["splits"]}))
    return meta


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_common_args(parser)
    prepare(resolve_config(parser.parse_args()))


if __name__ == "__main__":
    main()
