"""Pre-flight ladder + learning gate: prove the pipeline LEARNS before spending hours on a real run.

    python -m src.training.sanity --config configs/gate.yaml --output-root <dir>                 # stages 1-6 (~5 min)
    python -m src.training.sanity --config configs/gate.yaml --output-root <dir> --stages gate   # stage 7  (~10 min)
    python -m src.training.sanity --config configs/gate.yaml --stages all                        # everything

Each stage targets one specific way a reward-model run can silently fail (the v1 runs sat at 50% accuracy with loss
exactly ln2 = 0.6931 for two such reasons). Every check prints PASS / WARN / FAIL; a FAIL stops the ladder and the
process exits non-zero ("do not start the real run").

  env      GPU present, precision resolved sanely (a T4 must NOT use bf16)
  model    pretrained weights really loaded, all parameters fp32 (fp16 weights silently stop learning)
  data     tokens decode, chosen != rejected, response region marked correctly, little truncation / [UNK]
  init     untrained loss is about ln2, rewards are finite fp32, the reward depends on the response
  grad     gradients finite and non-zero, GradScaler applies a step, parameters really change
  overfit  the model memorises 4 pairs within a few dozen steps (printed EVERY step)
  gate     real training on 3,000 pairs: validation accuracy leaves coin-flip territory, rewards spread out

A passing ladder shows the code CAN learn. It does not promise a final accuracy; see PLAN.md for realistic targets.
"""
from __future__ import annotations

import argparse
import copy
import gc
import json
import math
import sys
import time
import traceback
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from src.data.dataset import PairCollator, PreferenceDataset, read_jsonl
from src.data.preprocess import prepare, processed_is_current
from src.models.reward_model import RESP_POOLINGS, RewardModel, load_tokenizer
from src.training.loss import bradley_terry_loss
from src.training.train import train
from src.utils.config import add_common_args, load_config, resolve_config
from src.utils.env import autocast_context, collect_env_info, get_device, resolve_precision, set_seed

LN2 = math.log(2)
PRE_STAGES = ["env", "model", "data", "init", "grad", "overfit"]
ALL_STAGES = PRE_STAGES + ["gate"]
GATE_DEFAULTS = {"min_val_acc": 0.57, "max_val_loss": 0.690, "min_margin_std": 0.02, "overfit_pairs": 4,
                 "overfit_steps": 60, "overfit_lr_encoder": 3.0e-5, "overfit_lr_head": 3.0e-4,
                 "overfit_target_loss": 0.15}


# ----------------------------------------------------------------------------- reporting
class Report:
    def __init__(self) -> None:
        self.rows: list[dict] = []

    def add(self, stage: str, name: str, status: str, detail: str = "", hint: str = "") -> bool:
        self.rows.append({"stage": stage, "check": name, "status": status, "detail": detail, "hint": hint})
        print(f"  [{status}] {name}" + (f": {detail}" if detail else ""), flush=True)
        if status == "FAIL" and hint:
            print(f"         -> {hint}", flush=True)
        return status != "FAIL"

    def check(self, stage: str, name: str, ok: bool, detail: str = "", hint: str = "", warn_only: bool = False) -> bool:
        return self.add(stage, name, "PASS" if ok else ("WARN" if warn_only else "FAIL"), detail, hint)

    def stage_failed(self, stage: str) -> bool:
        return any(r["stage"] == stage and r["status"] == "FAIL" for r in self.rows)


class Ctx:
    """Lazily built shared state: config, device, precision, tokenizer and a small tokenized sample of train pairs."""

    SAMPLE_PAIRS = 256

    def __init__(self, cfg: dict) -> None:
        self.cfg = cfg
        self.gate = {**GATE_DEFAULTS, **(cfg.get("gate") or {})}
        self.device = get_device()
        self.precision = resolve_precision(cfg["train"]["precision"], self.device)
        self._tok = None
        self._ds: PreferenceDataset | None = None

    @property
    def proc_dir(self) -> Path:
        return Path(self.cfg["paths"]["data_dir"]) / "processed" / self.cfg["run_name"]

    @property
    def tokenizer(self):
        if self._tok is None:
            self._tok = load_tokenizer(self.cfg["model"]["name"])
        return self._tok

    def dataset(self) -> PreferenceDataset:
        if self._ds is None:
            if not processed_is_current(self.cfg, self.proc_dir):
                prepare(self.cfg)
            rows = read_jsonl(self.proc_dir / "train.jsonl")[: self.SAMPLE_PAIRS]
            d = self.cfg["data"]
            self._ds = PreferenceDataset(rows, self.tokenizer, d["max_len"], d["max_response_tokens"])
        return self._ds

    def batch(self, n_pairs: int) -> dict:
        ds = self.dataset()
        b = PairCollator(self.tokenizer.pad_token_id)([ds[i] for i in range(n_pairs)])
        return {k: (v.to(self.device) if torch.is_tensor(v) else v) for k, v in b.items()}

    def build_model(self) -> RewardModel:
        m = self.cfg["model"]
        return RewardModel.from_pretrained_encoder(
            m["name"], pooling=m["pooling"], head_hidden=m["head_hidden"], head_dropout=m["head_dropout"],
            gradient_checkpointing=m["gradient_checkpointing"]).to(self.device)

    def make_scaler(self):
        return torch.amp.GradScaler("cuda", enabled=(self.precision == "fp16" and self.device.type == "cuda"))


def _free_gpu() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def _train_step(model, opt, scaler, batch: dict, n_pairs: int, precision: str, device) -> dict:
    """One optimizer step on one batch. Returns loss/acc/reward_std/grad_norm and whether GradScaler skipped it."""
    opt.zero_grad(set_to_none=True)
    with autocast_context(precision, device):
        rc, rr = model.pair_rewards(batch["input_ids"], batch["attention_mask"], n_pairs, batch["resp_mask"])
    loss = bradley_terry_loss(rc, rr)
    scaler.scale(loss).backward()
    scaler.unscale_(opt)
    gn = float(torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0))
    scale_before = scaler.get_scale()
    stepped = scaler.is_enabled() or math.isfinite(gn)   # never step an unscaled optimizer with non-finite gradients
    if stepped:
        scaler.step(opt)
        scaler.update()
    skipped = (not stepped) or scaler.get_scale() < scale_before
    return {"loss": float(loss.item()), "acc": float((rc.float() > rr.float()).float().mean().item()),
            "reward_std": float(torch.cat([rc, rr]).detach().float().std().item()), "grad_norm": gn,
            "skipped": skipped}


# ----------------------------------------------------------------------------- stage 1: environment
def stage_env(ctx: Ctx, rep: Report) -> None:
    info = collect_env_info()
    print(f"  torch {info['torch']} | transformers {info.get('transformers')} | gpu {info.get('gpu_name')} "
          f"| vram {info.get('vram_total_gb')} GB | compute capability {info.get('compute_capability')}")
    rep.check("env", "GPU available", ctx.device.type == "cuda", ctx.device.type,
              hint="Runtime > Change runtime type > T4 GPU, reconnect, rerun. Full fine-tuning on CPU is impractical.")
    if ctx.device.type != "cuda":
        return
    cc = int(str(info["compute_capability"]).split(".")[0])
    expect = "bf16" if cc >= 8 else "fp16"
    # Only bf16 on a GPU without native bf16 is wrong (the v1 runs did this). fp32, or fp16 on a newer GPU, are legitimate choices.
    rep.check("env", "precision is sane for this GPU", not (ctx.precision == "bf16" and cc < 8),
              f"{ctx.precision} on compute capability {info['compute_capability']}"
              + ("" if ctx.precision == expect else f" (auto would pick {expect})"),
              hint="bf16 is only emulated on a T4 (the v1 runs used it). Set train.precision=fp16 or auto.")
    rep.check("env", "enough free VRAM", info["vram_free_gb"] >= 10, f"{info['vram_free_gb']} GB free",
              warn_only=True, hint="Restart the runtime to clear leftover GPU memory.")


# ----------------------------------------------------------------------------- stage 2: model weights
def stage_model(ctx: Ctx, rep: Report) -> None:
    set_seed(ctx.cfg["seed"])
    model = ctx.build_model()
    dtypes = model.param_dtypes()
    rep.check("model", "all parameters are fp32 (master weights)", set(dtypes) == {"torch.float32"}, str(dtypes),
              hint="fp16 weights silently stop learning: AdamW updates are rounded away.")
    rep.add("model", "parameter count", "PASS", f"{sum(p.numel() for p in model.parameters()) / 1e6:.1f}M, "
            f"pooling={model.pooling}, head input dim={model.head.net[1].in_features}")
    # A randomly initialised embedding has near-identical row norms (CV ~0.03); a pretrained one varies a lot.
    norms = model.encoder.get_input_embeddings().weight.detach().float().norm(dim=1)
    cv = float((norms.std() / norms.mean()).item())
    rep.check("model", "encoder looks pretrained (not random)", cv > 0.08, f"embedding row-norm CV = {cv:.3f}",
              warn_only=True, hint="Weights may not have loaded from microsoft/deberta-v3-base; check the [model] log lines.")
    del model


# ----------------------------------------------------------------------------- stage 3: data / tokenization
def stage_data(ctx: Ctx, rep: Report) -> None:
    ds = ctx.dataset()
    tok = ctx.tokenizer
    n = len(ds)
    rep.check("data", "enough training pairs loaded", n >= 64, f"{n} pairs in the sample")
    same = sum(c == r for c, r in zip(ds.chosen_ids, ds.rejected_ids))
    # A rare pair can tokenize identically (both responses truncated alike, or they differ only in whitespace); many cannot.
    rep.check("data", "chosen and rejected inputs differ", same / n <= 0.01, f"{same} of {n} pairs identical",
              hint="Identical inputs can never be separated; the response may have been truncated away.")
    sep = tok.sep_token_id
    # resp_start must sit right after the [SEP] that closes the prompt, and the sequence must end with [SEP].
    bad = sum(not (2 <= s < len(ids) and ids[s - 1] == sep and ids[-1] == sep)
              for ids, s in zip(ds.chosen_ids + ds.rejected_ids, ds.chosen_start + ds.rejected_start))
    rep.check("data", "response region marked correctly", bad == 0,
              f"{bad} sequences where [SEP] does not sit right before the response / at the end",
              hint="resp_start is off: response pooling would average the wrong tokens.")
    all_ids = [t for ids in ds.chosen_ids + ds.rejected_ids for t in ids]
    unk = float(np.mean(np.array(all_ids) == tok.unk_token_id)) if tok.unk_token_id is not None else 0.0
    rep.check("data", "[UNK] tokens are rare", unk < 0.01, f"{unk:.3%}", hint="Tokenizer problem (sentencepiece/protobuf).")
    rep.check("data", "little truncation", ds.truncated_fraction < 0.4, f"{ds.truncated_fraction:.1%} of pairs truncated",
              warn_only=True, hint="Consider data.max_len=640 or a larger max_response_tokens.")
    lens = [len(x) for x in ds.chosen_ids]
    longer = float(np.mean([len(c) > len(r) for c, r in zip(ds.chosen_ids, ds.rejected_ids)]))
    rep.add("data", "sequence lengths", "PASS", f"median {int(np.median(lens))} tokens, max {max(lens)}; "
            f"chosen is the longer sequence in {longer:.0%} of pairs")
    c0, r0 = ds.chosen_ids[0], ds.rejected_ids[0]
    print("  example, last prompt tokens :", repr(tok.decode(c0[max(1, ds.chosen_start[0] - 40):ds.chosen_start[0] - 1])[-160:]))
    print("  example, CHOSEN  response   :", repr(tok.decode(c0[ds.chosen_start[0]:-1])[:160]))
    print("  example, REJECTED response  :", repr(tok.decode(r0[ds.rejected_start[0]:-1])[:160]))


# ----------------------------------------------------------------------------- stage 4: behaviour at initialisation
@torch.no_grad()
def stage_init(ctx: Ctx, rep: Report) -> None:
    set_seed(ctx.cfg["seed"])
    model = ctx.build_model().eval()
    n = 8
    b = ctx.batch(n)
    with autocast_context(ctx.precision, ctx.device):
        r = model(b["input_ids"], b["attention_mask"], b["resp_mask"])
    rc, rr = r[:n], r[n:]
    rep.check("init", "rewards are finite", bool(torch.isfinite(r).all()), f"range [{r.min():.3f}, {r.max():.3f}]")
    rep.check("init", "reward is fp32 under autocast", r.dtype == torch.float32, str(r.dtype),
              hint="A half-precision reward is rounded to ~1e-3 steps, which erases early learning signal (v1 bug).")
    loss = float(bradley_terry_loss(rc, rr))
    rep.check("init", "untrained loss is about ln2", abs(loss - LN2) < 0.25, f"{loss:.4f} (ln2 = {LN2:.4f})")
    rep.check("init", "rewards differ between examples", float(r.std()) > 1e-6, f"std = {float(r.std()):.2e}",
              hint="A constant reward can't rank anything.")
    sens = float(((rc - rr).abs() > 1e-7).float().mean())
    rep.check("init", "chosen and rejected get different rewards", sens >= 0.9, f"differ in {sens:.0%} of pairs",
              hint="The model is not seeing the response tokens (check truncation).")
    if model.pooling in RESP_POOLINGS:
        # The previous check cannot catch a dead mask (inputs differ anyway). This one can: blank the mask and the
        # response-pooled half of the features vanishes, so the reward must move.
        with autocast_context(ctx.precision, ctx.device):
            r_blank = model(b["input_ids"], b["attention_mask"], torch.zeros_like(b["resp_mask"]))
        moved = float(((r - r_blank).abs() > 1e-7).float().mean())
        rep.check("init", "response mask is wired into the reward", moved >= 0.9,
                  f"reward changes for {moved:.0%} of sequences when the response mask is blanked",
                  hint="resp_mask is not reaching pool_hidden; the model cannot tell the response from the prompt.")
    else:
        rep.add("init", "response mask is wired into the reward", "PASS", f"not applicable for pooling={model.pooling}")
    resp_tokens = b["resp_mask"].sum(dim=1)
    rep.check("init", "every sequence has response tokens", bool((resp_tokens >= 2).all()),
              f"min {int(resp_tokens.min())}, median {int(resp_tokens.float().median())} response tokens")
    del model


# ----------------------------------------------------------------------------- stage 5: gradients and updates
def stage_grad(ctx: Ctx, rep: Report) -> None:
    set_seed(ctx.cfg["seed"])
    t = ctx.cfg["train"]
    model = ctx.build_model().train()
    opt = torch.optim.AdamW(model.trainable_param_groups(t["lr_encoder"], t["lr_head"], t["weight_decay"]),
                            betas=(0.9, 0.999), eps=1e-6)
    scaler = ctx.make_scaler()
    n = 4
    b = ctx.batch(n)
    enc = [(name, p) for name, p in model.named_parameters() if name.startswith("encoder.")]
    sample = enc[::max(1, len(enc) // 40)]
    before = {name: p.detach().clone() for name, p in sample}

    skipped, applied, res = 0, False, {}
    for _ in range(8):   # fp16 GradScaler may skip the first few steps while it calibrates its scale; that is normal
        res = _train_step(model, opt, scaler, b, n, ctx.precision, ctx.device)
        if res["skipped"]:
            skipped += 1
            continue
        applied = True
        break
    rep.check("grad", "an optimizer step was applied", applied, f"{skipped} skipped while GradScaler calibrated",
              hint="All 8 attempts hit inf/NaN gradients: fp16 overflow. Try train.precision=fp32.")
    rep.check("grad", "GradScaler skipped few steps", skipped <= 5, f"{skipped} skipped", warn_only=True)
    rep.check("grad", "gradient norm finite and > 0", math.isfinite(res.get("grad_norm", float("nan")))
              and res.get("grad_norm", 0.0) > 0, f"{res.get('grad_norm', float('nan')):.3f}")
    nz = sum(1 for _, p in enc if p.grad is not None and bool((p.grad.abs().sum() > 0).item()))
    rep.check("grad", "encoder receives gradient", nz / len(enc) >= 0.6, f"{nz}/{len(enc)} tensors have non-zero grad",
              warn_only=nz / len(enc) >= 0.3, hint="Most of the encoder is not trained: check requires_grad / the forward path.")
    head_ok = all(p.grad is not None and bool((p.grad.abs().sum() > 0).item())
                  for name, p in model.named_parameters() if name.startswith("head.") and "weight" in name)
    rep.check("grad", "reward head receives gradient", head_ok)
    changed = sum(not torch.equal(before[name], p.detach()) for name, p in sample)
    rep.check("grad", "parameters actually change after a step", applied and changed / len(sample) >= 0.8,
              f"{changed}/{len(sample)} sampled encoder tensors changed",
              hint="Updates are being rounded away (fp16 weights?) or the optimizer is not attached to the model.")
    del model, opt
    _free_gpu()


# ----------------------------------------------------------------------------- stage 6: memorise a tiny batch
def stage_overfit(ctx: Ctx, rep: Report) -> None:
    set_seed(ctx.cfg["seed"])
    g, t = ctx.gate, ctx.cfg["train"]
    model = ctx.build_model().train()
    opt = torch.optim.AdamW(model.trainable_param_groups(g["overfit_lr_encoder"], g["overfit_lr_head"], t["weight_decay"]),
                            betas=(0.9, 0.999), eps=1e-6)
    scaler = ctx.make_scaler()
    n = int(g["overfit_pairs"])
    b = ctx.batch(n)
    losses: list[float] = []
    hit = None
    print(f"  memorising {n} fixed pairs (constant lr, loss printed at EVERY step; 0.693 = knows nothing):")
    for step in range(1, int(g["overfit_steps"]) + 1):
        r = _train_step(model, opt, scaler, b, n, ctx.precision, ctx.device)
        if not r["skipped"]:
            losses.append(r["loss"])
        print(f"    step {step:>3}  loss {r['loss']:.4f}  acc {r['acc']:.2f}  reward_std {r['reward_std']:.3f}  "
              f"grad_norm {r['grad_norm']:.2f}" + ("  (step skipped by GradScaler)" if r["skipped"] else ""), flush=True)
        if len(losses) >= 3 and float(np.mean(losses[-3:])) < g["overfit_target_loss"]:
            hit = step
            break
    best3 = min((float(np.mean(losses[i:i + 3])) for i in range(max(1, len(losses) - 2))), default=float("inf"))
    rep.check("overfit", f"memorises {n} pairs (loss < {g['overfit_target_loss']})", hit is not None,
              f"after {hit} steps" if hit else f"best 3-step loss {best3:.3f}",
              warn_only=best3 < 0.4,
              hint="The model cannot even memorise 4 examples, so the optimisation is broken (not the amount of data).")
    if len(losses) >= 10:
        rep.check("overfit", "loss trends down", float(np.mean(losses[-5:])) < float(np.mean(losses[:5])) - 0.1,
                  f"first 5 steps {np.mean(losses[:5]):.3f} -> last 5 steps {np.mean(losses[-5:]):.3f}")
    del model, opt
    _free_gpu()


# ----------------------------------------------------------------------------- stage 7: the real learning gate
def stage_gate(ctx: Ctx, rep: Report) -> None:
    cfg, g = copy.deepcopy(ctx.cfg), ctx.gate
    run_dir = Path(cfg["paths"]["output_root"]) / cfg["run_name"]
    try:
        summary = train(cfg, resume=False, overwrite=True)
    except torch.cuda.OutOfMemoryError:
        raise                   # an OOM is a subclass of RuntimeError; let run() report it with the right hint
    except RuntimeError as e:   # collapse / not-learning / non-finite guards raise RuntimeError
        rep.add("gate", "training run", "FAIL", str(e)[:400],
                hint="The run was stopped by a guard. Look at the loss / reward_std / grad_scale columns in metrics.jsonl.")
        return
    m = pd.read_json(run_dir / "metrics.jsonl", lines=True)
    tr, va = m[m.type == "train"], m[m.type == "val"]
    print("\n  validation curve (1000 val pairs; one std error is about 1.6 points):")
    print(va[["step", "val_acc", "val_loss", "val_margin_mean"]].to_string(index=False))
    best = summary["val_at_best"]
    rep.check("gate", f"best val accuracy >= {g['min_val_acc']}", best["acc"] >= g["min_val_acc"],
              f"{best['acc']:.4f} (step {summary['best_checkpoint_step']})",
              hint="Not clearly above a coin flip after 188 steps. Try model.pooling=resp_mean, train.lr_encoder=2.0e-5 or 1.0e-5.")
    rep.check("gate", f"val loss < {g['max_val_loss']} (coin flip = {LN2:.4f})", best["loss"] < g["max_val_loss"],
              f"{best['loss']:.4f}")
    rep.check("gate", "rewards are spread out (not collapsed)", best["margin_std"] >= g["min_margin_std"],
              f"val margin std = {best['margin_std']:.4f} (collapsed v1 runs: about 0.0003)")
    if len(tr) >= 40:
        first, last = tr.loss.iloc[:20].mean(), tr.loss.iloc[-20:].mean()
        rep.check("gate", "train loss falls", last < first - 0.003, f"first 20 logged steps {first:.4f} -> last 20 {last:.4f}",
                  warn_only=True)
    pps = float(tr.pairs_per_sec.iloc[-1]) if len(tr) else float("nan")      # training only, validation excluded
    eval_s = float(va.eval_seconds.mean()) if "eval_seconds" in va and len(va) else float("nan")
    etas = []
    for name in ("main", "full"):    # projected minutes = training time + the validation passes that run adds
        try:
            c = load_config(Path(__file__).resolve().parents[2] / "configs" / f"{name}.yaml")
            steps = math.ceil(c["data"]["train_pairs"] / (c["train"]["batch_size"] * c["train"]["grad_accum"]))
            n_evals = steps // c["train"]["eval_every_steps"] + 1
            etas.append(f"{c['run_name']} ~{(c['data']['train_pairs'] / pps + n_evals * eval_s) / 60:.0f} min")
        except (OSError, KeyError):
            pass
    rep.add("gate", "speed / memory", "PASS", f"{pps:.1f} pairs/s while training, validation pass {eval_s:.0f}s, "
            f"peak {summary['peak_gpu_mem_gb']} GB, precision {summary['precision']} -> projected: " + ", ".join(etas))
    base = summary.get("longer_wins_baseline_test_acc")
    rep.add("gate", "reference numbers (test sample)", "PASS",
            f"test acc {summary['test']['acc']:.4f} on {cfg['data'].get('test_pairs') or 'all'} pairs; "
            f"'always pick the longer answer' = {base if base is None else format(base, '.4f')}")


STAGES = {"env": stage_env, "model": stage_model, "data": stage_data, "init": stage_init, "grad": stage_grad,
          "overfit": stage_overfit, "gate": stage_gate}


# ----------------------------------------------------------------------------- driver
def run(cfg: dict, stages: list[str]) -> tuple[Report, bool]:
    ctx, rep = Ctx(cfg), Report()
    print(f"[sanity] run={cfg['run_name']} device={ctx.device} precision={ctx.precision} pooling={cfg['model']['pooling']} "
          f"lr_encoder={cfg['train']['lr_encoder']}")
    ok = True
    for st in stages:
        print(f"\n=== stage: {st} ===", flush=True)
        t0 = time.time()
        try:
            STAGES[st](ctx, rep)
        except torch.cuda.OutOfMemoryError:
            rep.add(st, "GPU memory", "FAIL", "CUDA out of memory",
                    hint="--set train.batch_size=2 train.grad_accum=16 model.gradient_checkpointing=true")
        except Exception as e:  # an unexpected crash is also a failed check
            traceback.print_exc()
            rep.add(st, "stage crashed", "FAIL", f"{type(e).__name__}: {e}")
        finally:
            _free_gpu()
        print(f"  ({time.time() - t0:.0f}s)")
        if rep.stage_failed(st):
            ok = False
            break
    return rep, ok


def _save_report(cfg: dict, rep: Report, ok: bool, stages: list[str]) -> Path:
    out = Path(cfg["paths"]["output_root"])
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"sanity_{cfg['run_name']}.json"
    prior = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"stages": {}}
    for st in stages:
        prior["stages"][st] = [r for r in rep.rows if r["stage"] == st]
    prior["last_ok"] = ok
    path.write_text(json.dumps(prior, indent=2), encoding="utf-8")
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_common_args(parser)
    parser.add_argument("--stages", default=",".join(PRE_STAGES),
                        help=f"comma list from {ALL_STAGES}, or 'all' (default: everything except the gate)")
    args = parser.parse_args()
    cfg = resolve_config(args)
    stages = ALL_STAGES if args.stages == "all" else [s.strip() for s in args.stages.split(",") if s.strip()]
    unknown = [s for s in stages if s not in STAGES]
    if unknown:
        raise SystemExit(f"unknown stage(s) {unknown}; choose from {ALL_STAGES}")

    rep, ok = run(cfg, stages)
    n = {s: sum(r["status"] == s for r in rep.rows) for s in ("PASS", "WARN", "FAIL")}
    report_path = _save_report(cfg, rep, ok, stages)
    print("\n" + "=" * 70)
    print(f"RESULT: {n['PASS']} passed, {n['WARN']} warnings, {n['FAIL']} failed  (report: {report_path})")
    if not ok:
        print("NOT READY. Do NOT start the real runs. Fix the FAIL above (see the '->' hint) and rerun this stage.")
        sys.exit(1)
    print("GATE PASSED: the pipeline learns. You can start main_10k." if "gate" in stages else
          "READY for the next stage (the learning gate).")


if __name__ == "__main__":
    main()
