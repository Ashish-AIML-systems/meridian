"""Custom PyTorch training loop: full fine-tuning of DeBERTa-v3-base + reward head, Bradley-Terry loss.

    python -m src.training.train --config configs/smoke.yaml [--output-root /content/drive/MyDrive/PreferenceLab/runs]

Outputs in <output_root>/<run_name>/:
    config.json, env.json, data_meta.json   what was run, on what hardware, on what data
    metrics.jsonl                           train/val metric stream (one JSON per line)
    best.pt                                 model weights at the best validation checkpoint
    last.pt                                 resumable state (model+optimizer+scheduler); removed after a clean finish
    tokenizer/, encoder_config/, reward_config.json   everything inference needs
    test_metrics.json, test_rewards.csv, summary.json
Re-running the same command after a Colab disconnect resumes from last.pt.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import shutil
import time
from pathlib import Path

import pandas as pd
import torch
from torch.utils.data import DataLoader
from tqdm.auto import tqdm

from src.data.dataset import PairCollator, PreferenceDataset, read_jsonl
from src.data.preprocess import prepare, processed_is_current
from src.evaluation.evaluate import evaluate
from src.models.reward_model import RewardModel, load_tokenizer
from src.training.loss import bradley_terry_loss
from src.utils.config import add_common_args, resolve_config
from src.utils.env import (autocast_context, collect_env_info, get_device, resolve_precision, set_seed,
                           torch_version_ok_for_bin_weights)


# ----------------------------------------------------------------------------- helpers
def _write_json(path: Path, obj) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2, default=str)


def _append_metric(path: Path, record: dict) -> None:
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(record, default=str) + "\n")


def _atomic_save(obj, path: Path) -> None:
    """Write to a temp file then rename, so a disconnect mid-write never corrupts the checkpoint."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    torch.save(obj, tmp)
    os.replace(tmp, path)


def make_step_groups(n_items: int, batch_size: int, grad_accum: int, seed: int, epoch: int) -> list[list[list[int]]]:
    """Deterministic shuffle -> micro-batches of indices -> groups of `grad_accum` (one optimizer step each)."""
    g = random.Random(seed * 1000003 + epoch)
    order = list(range(n_items))
    g.shuffle(order)
    micro = [order[i:i + batch_size] for i in range(0, n_items, batch_size)]
    return [micro[i:i + grad_accum] for i in range(0, len(micro), grad_accum)]


def make_scheduler(optimizer, total_steps: int, warmup_ratio: float):
    warmup = max(1, math.ceil(total_steps * warmup_ratio))

    def lr_lambda(step: int) -> float:
        if step < warmup:
            return (step + 1) / warmup
        return max(0.0, (total_steps - step) / max(1, total_steps - warmup))

    return torch.optim.lr_scheduler.LambdaLR(optimizer, lr_lambda)


def _gpu_peak_gb() -> float | None:
    return round(torch.cuda.max_memory_allocated() / 1024**3, 2) if torch.cuda.is_available() else None


def _config_fingerprint(cfg: dict) -> str:
    keep = {k: cfg[k] for k in ("seed", "data", "model", "train")}
    return json.dumps(keep, sort_keys=True, default=str)


# ----------------------------------------------------------------------------- main training routine
def train(cfg: dict, resume: bool = True, overwrite: bool = False) -> dict:
    t_cfg, d_cfg, m_cfg = cfg["train"], cfg["data"], cfg["model"]
    run_name = cfg["run_name"]
    out_dir = Path(cfg["paths"]["output_root"]) / run_name
    last_path, best_path = out_dir / "last.pt", out_dir / "best.pt"
    metrics_path = out_dir / "metrics.jsonl"

    if (out_dir / "summary.json").exists() and not overwrite:
        raise SystemExit(f"{out_dir} already holds a finished run (summary.json). "
                         f"Use --overwrite to rerun, or change run_name.")
    out_dir.mkdir(parents=True, exist_ok=True)

    set_seed(cfg["seed"])
    device = get_device()
    precision = resolve_precision(t_cfg["precision"], device)
    env = collect_env_info()
    env["precision_used"] = precision
    print(f"[env] device={device} gpu={env.get('gpu_name')} vram={env.get('vram_total_gb')} GB precision={precision}")
    if device.type != "cuda":
        print("[env] WARNING: no GPU detected. Full fine-tuning on CPU is impractically slow.")
    if not torch_version_ok_for_bin_weights():
        print("[env] WARNING: torch < 2.6; transformers may refuse to load pytorch_model.bin.")
    _write_json(out_dir / "env.json", env)
    _write_json(out_dir / "config.json", cfg)

    # ---- data
    proc_dir = Path(cfg["paths"]["data_dir"]) / "processed" / run_name
    if not processed_is_current(cfg, proc_dir):
        prepare(cfg)
    shutil.copy(proc_dir / "meta.json", out_dir / "data_meta.json")

    tokenizer = load_tokenizer(m_cfg["name"])
    t0 = time.time()
    datasets = {s: PreferenceDataset(read_jsonl(proc_dir / f"{s}.jsonl"), tokenizer,
                                     d_cfg["max_len"], d_cfg["max_response_tokens"])
                for s in ("train", "val", "test")}
    print(f"[data] tokenized in {time.time() - t0:.0f}s | " + " | ".join(
        f"{k}: {len(v)} pairs, {v.truncated_fraction:.1%} truncated" for k, v in datasets.items()))
    train_ds, val_ds, test_ds = datasets["train"], datasets["val"], datasets["test"]
    pad_id = tokenizer.pad_token_id
    collate = PairCollator(pad_id)

    # ---- model / optimizer
    model = RewardModel.from_pretrained_encoder(
        m_cfg["name"], pooling=m_cfg["pooling"], head_hidden=m_cfg["head_hidden"],
        head_dropout=m_cfg["head_dropout"], gradient_checkpointing=m_cfg["gradient_checkpointing"]).to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"[model] {m_cfg['name']} + reward head | {n_params / 1e6:.1f}M parameters, all trainable (full fine-tuning)")
    model.assert_fp32_params()
    print(f"[model] parameter dtypes: {model.param_dtypes()}  (fp32 master weights; autocast={precision})")

    optimizer = torch.optim.AdamW(model.trainable_param_groups(t_cfg["lr_encoder"], t_cfg["lr_head"],
                                                               t_cfg["weight_decay"]), betas=(0.9, 0.999), eps=1e-6)
    steps_per_epoch = len(make_step_groups(len(train_ds), t_cfg["batch_size"], t_cfg["grad_accum"], cfg["seed"], 0))
    total_steps = steps_per_epoch * t_cfg["epochs"]
    scheduler = make_scheduler(optimizer, total_steps, t_cfg["warmup_ratio"])
    scaler = torch.amp.GradScaler("cuda", enabled=(precision == "fp16" and device.type == "cuda"))
    print(f"[train] {steps_per_epoch} optimizer steps/epoch x {t_cfg['epochs']} epoch(s) = {total_steps} steps | "
          f"effective batch {t_cfg['batch_size'] * t_cfg['grad_accum']} pairs")

    # ---- resume
    global_step, best_value, best_step = 0, -float("inf"), -1
    collapse_evals = 0
    best_acc_seen, learning_checked, eval_seconds = 0.0, False, 0.0
    lc_cfg = t_cfg.get("learning_check") or {}
    if resume and last_path.exists():
        state = torch.load(last_path, map_location="cpu", weights_only=False)
        if state["fingerprint"] != _config_fingerprint(cfg):
            raise SystemExit("last.pt was made with a different config. Delete it (or use --no-resume) to start over.")
        model.load_state_dict(state["model"])
        optimizer.load_state_dict(state["optimizer"])
        scheduler.load_state_dict(state["scheduler"])
        if state["scaler"]:  # empty when the saving session ran without fp16 (e.g. bf16); an enabled scaler rejects {}
            scaler.load_state_dict(state["scaler"])
        global_step, best_value, best_step = state["global_step"], state["best_value"], state["best_step"]
        # The not-learning guard must remember what earlier sessions saw, or a resume can abort a healthy run.
        best_acc_seen = state.get("best_acc_seen", 0.0)
        learning_checked = state.get("learning_checked", bool(lc_cfg) and global_step >= lc_cfg.get("at_step", 0))
        print(f"[resume] continuing from step {global_step}/{total_steps} (best so far at step {best_step})")
        del state
    else:
        if metrics_path.exists():
            metrics_path.unlink()

    def save_resume_state() -> None:
        _atomic_save({"model": model.state_dict(), "optimizer": optimizer.state_dict(),
                      "scheduler": scheduler.state_dict(), "scaler": scaler.state_dict(),
                      "global_step": global_step, "best_value": best_value, "best_step": best_step,
                      "best_acc_seen": best_acc_seen, "learning_checked": learning_checked,
                      "fingerprint": _config_fingerprint(cfg)}, last_path)

    def run_validation() -> dict:
        nonlocal best_value, best_step, collapse_evals, best_acc_seen, learning_checked, eval_seconds
        t_eval = time.time()
        m, _ = evaluate(model, val_ds, pad_id, device, precision, batch_size=t_cfg["batch_size"] * 2)
        this_eval_seconds = time.time() - t_eval
        eval_seconds += this_eval_seconds
        best_acc_seen = max(best_acc_seen, m["acc"])
        value = m["acc"] if t_cfg["best_metric"] == "val_acc" else -m["loss"]
        improved = value > best_value
        if improved:
            best_value, best_step = value, global_step
            _atomic_save({"model": model.state_dict(), "step": global_step, "val": m}, best_path)
        rec = {"type": "val", "step": global_step, "val_acc": m["acc"], "val_loss": m["loss"],
               "val_margin_mean": m["margin_mean"], "val_margin_std": m["margin_std"], "best": improved,
               "eval_seconds": round(this_eval_seconds, 2), "peak_mem_gb": _gpu_peak_gb()}
        _append_metric(metrics_path, rec)
        tqdm.write(f"  [val @ step {global_step}] acc={m['acc']:.4f} loss={m['loss']:.4f} "
                   f"margin={m['margin_mean']:.3f} margin_std={m['margin_std']:.4f}"
                   f"{'  <- best, saved' if improved else ''}")
        # Reward collapse: every pair gets (almost) the same reward, so loss sits at ln2 = 0.6931 and nothing is learned.
        collapse_evals = collapse_evals + 1 if m["margin_std"] < 1e-3 else 0
        patience = t_cfg.get("collapse_patience", 3)
        if patience and collapse_evals >= patience:
            raise RuntimeError(
                f"Reward collapse: val margin std < 1e-3 for {collapse_evals} consecutive evaluations "
                f"(loss={m['loss']:.4f}, ln2=0.6931). The model outputs a near-constant reward. Stopping to save "
                f"compute. Run the pre-flight ladder (python -m src.training.sanity), then try a lower learning "
                f"rate (train.lr_encoder=1.0e-5) or fp32 (train.precision=fp32).")
        # Not-learning guard: by `at_step`, validation accuracy must have left coin-flip territory at least once.
        if lc_cfg and not learning_checked and global_step >= lc_cfg["at_step"]:
            learning_checked = True
            if best_acc_seen < lc_cfg["min_val_acc"]:
                raise RuntimeError(
                    f"Not learning: best val accuracy so far is {best_acc_seen:.3f} (< {lc_cfg['min_val_acc']}) at step "
                    f"{global_step}. Stopping early instead of spending hours on a run that is stuck at a coin flip. "
                    f"Check the train log for loss/reward_std/grad_scale, then run python -m src.training.sanity.")
        return m

    # ---- training loop
    model.train()
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats()
    start_epoch, skip_groups = divmod(global_step, steps_per_epoch)
    run_t0 = time.time()
    pairs_seen = 0
    win_loss, win_correct, win_pairs, win_rstd = 0.0, 0, 0, 0.0
    loss_ema, nonfinite = None, 0
    bar = tqdm(total=total_steps, initial=global_step, desc=run_name, dynamic_ncols=True)

    try:
        for epoch in range(start_epoch, t_cfg["epochs"]):
            groups = make_step_groups(len(train_ds), t_cfg["batch_size"], t_cfg["grad_accum"], cfg["seed"], epoch)
            if epoch == start_epoch:
                groups = groups[skip_groups:]
            flat = [mb for g in groups for mb in g]
            loader = DataLoader(train_ds, batch_sampler=flat, collate_fn=collate, num_workers=t_cfg["num_workers"],
                                pin_memory=(device.type == "cuda"))
            it = iter(loader)
            for group in groups:
                optimizer.zero_grad(set_to_none=True)
                step_loss, step_pairs = 0.0, 0
                for _ in group:
                    batch = next(it)
                    ids = batch["input_ids"].to(device, non_blocking=True)
                    mask = batch["attention_mask"].to(device, non_blocking=True)
                    resp = batch["resp_mask"].to(device, non_blocking=True)
                    with autocast_context(precision, device):
                        rc, rr = model.pair_rewards(ids, mask, batch["n_pairs"], resp)
                    loss = bradley_terry_loss(rc, rr)
                    loss_val = loss.item()
                    if not math.isfinite(loss_val):  # fp16 overflow in the forward pass; a few are survivable, many are not
                        nonfinite += 1
                        if nonfinite > 5:
                            raise RuntimeError(f"Loss is not finite ({loss_val}) for the {nonfinite}th time at step "
                                               f"{global_step}. Try train.precision=fp32 or a lower learning rate.")
                        continue
                    scaler.scale(loss / len(group)).backward()
                    n = batch["n_pairs"]
                    step_loss += loss_val * n
                    step_pairs += n
                    win_loss += loss_val * n
                    win_correct += int((rc.float() > rr.float()).sum().item())
                    win_rstd += float(torch.cat([rc, rr]).detach().float().std()) * n
                    win_pairs += n
                    pairs_seen += n

                if step_pairs == 0:  # every micro-batch of this step was skipped (non-finite loss): nothing to update
                    continue
                scaler.unscale_(optimizer)
                grad_norm = torch.nn.utils.clip_grad_norm_(model.parameters(), t_cfg["max_grad_norm"])
                if not scaler.is_enabled() and not math.isfinite(float(grad_norm)):
                    # fp32/bf16 have no GradScaler to skip a bad step; stepping on NaN gradients would poison the weights.
                    nonfinite += 1
                    if nonfinite > 5:
                        raise RuntimeError(f"Gradient norm is not finite for the {nonfinite}th time at step {global_step}. "
                                           f"Try a lower learning rate (train.lr_encoder=1.0e-5).")
                    continue
                scaler.step(optimizer)
                scaler.update()
                scheduler.step()
                global_step += 1
                bar.update(1)

                # Learning is visible on EVERY optimizer step: this step's loss and its running average.
                if step_pairs:
                    this = step_loss / step_pairs
                    loss_ema = this if loss_ema is None else 0.9 * loss_ema + 0.1 * this
                    bar.set_postfix(loss=f"{this:.4f}", ema=f"{loss_ema:.4f}",
                                    scale=f"{scaler.get_scale():.0f}" if scaler.is_enabled() else "-",
                                    mem=f"{_gpu_peak_gb()}GB")

                if global_step % t_cfg["log_every_steps"] == 0 or global_step == total_steps:
                    if win_pairs:
                        rec = {"type": "train", "step": global_step, "epoch": round(global_step / steps_per_epoch, 3),
                               "loss": win_loss / win_pairs, "acc": win_correct / win_pairs,
                               "reward_std": win_rstd / win_pairs,
                               "grad_norm": float(grad_norm), "grad_scale": float(scaler.get_scale()),
                               "lr_encoder": optimizer.param_groups[0]["lr"],
                               # training speed only: validation time is excluded (it is logged as eval_seconds)
                               "pairs_per_sec": pairs_seen / max(1e-9, time.time() - run_t0 - eval_seconds),
                               "peak_mem_gb": _gpu_peak_gb()}
                        _append_metric(metrics_path, rec)
                    win_loss, win_correct, win_pairs, win_rstd = 0.0, 0, 0, 0.0

                if global_step % t_cfg["eval_every_steps"] == 0 or global_step == total_steps:
                    run_validation()
                    model.train()
                if (global_step % t_cfg["save_every_steps"] == 0) and global_step < total_steps:
                    save_resume_state()
    except torch.cuda.OutOfMemoryError:
        bar.close()
        print("\n[OOM] CUDA ran out of memory. Try, in order: train.batch_size=2 (raise train.grad_accum to keep "
              "the effective batch), model.gradient_checkpointing=true, data.max_len=384.\n"
              "Re-running the same command resumes from the last saved step.")
        raise
    bar.close()
    train_seconds = time.time() - run_t0

    # ---- final: reload best weights, evaluate on the held-out test set
    if not best_path.exists():  # e.g. resumed at the very end
        run_validation()
    best = torch.load(best_path, map_location="cpu", weights_only=False)
    model.load_state_dict(best["model"])
    test_metrics, test_rewards = evaluate(model, test_ds, pad_id, device, precision,
                                          batch_size=t_cfg["batch_size"] * 2, detailed=True)
    test_metrics["checkpoint_step"] = best["step"]
    _write_json(out_dir / "test_metrics.json", test_metrics)
    pd.DataFrame({"id": [r["id"] for r in test_ds.rows], "r_chosen": test_rewards["r_chosen"],
                  "r_rejected": test_rewards["r_rejected"],
                  "chosen_tokens": test_ds.chosen_resp_tokens, "rejected_tokens": test_ds.rejected_resp_tokens}
                 ).to_csv(out_dir / "test_rewards.csv", index=False)

    # inference assets
    tokenizer.save_pretrained(out_dir / "tokenizer")
    model.encoder.config.save_pretrained(out_dir / "encoder_config")
    _write_json(out_dir / "reward_config.json", {
        "encoder": m_cfg["name"], "pooling": m_cfg["pooling"], "head_hidden": m_cfg["head_hidden"],
        "head_dropout": m_cfg["head_dropout"], "max_len": d_cfg["max_len"],
        "max_response_tokens": d_cfg["max_response_tokens"]})

    summary = {
        "run_name": run_name, "best_checkpoint_step": best["step"], "best_selection_rule": t_cfg["best_metric"],
        "val_at_best": best["val"], "test": {k: test_metrics[k] for k in ("acc", "loss", "margin_mean", "ece")},
        "train_seconds_this_session": round(train_seconds, 1), "total_steps": total_steps,
        "peak_gpu_mem_gb": _gpu_peak_gb(), "gpu": env.get("gpu_name"), "vram_gb": env.get("vram_total_gb"),
        "precision": precision, "n_train_pairs": len(train_ds),
        "pooling": m_cfg["pooling"], "lr_encoder": t_cfg["lr_encoder"], "lr_head": t_cfg["lr_head"],
        "effective_batch_pairs": t_cfg["batch_size"] * t_cfg["grad_accum"], "epochs": t_cfg["epochs"],
        "longer_wins_baseline_test_acc": (test_metrics.get("length_bias") or {}).get("longer_wins_accuracy"),
    }
    base_acc = summary["longer_wins_baseline_test_acc"]
    summary["beats_length_baseline"] = bool(base_acc is not None and test_metrics["acc"] > base_acc)
    _write_json(out_dir / "summary.json", summary)
    if last_path.exists():
        last_path.unlink()  # resumable state is no longer needed after a clean finish
    print("\n=== finished ===")
    print(json.dumps(summary, indent=2))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_common_args(parser)
    parser.add_argument("--no-resume", action="store_true", help="Ignore last.pt and start from scratch")
    parser.add_argument("--overwrite", action="store_true", help="Allow rerunning a run that already finished")
    args = parser.parse_args()
    train(resolve_config(args), resume=not args.no_resume, overwrite=args.overwrite)


if __name__ == "__main__":
    main()
