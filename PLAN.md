# Meridian reward model (PreferenceLab) v2: retraining plan

Status: code rewritten, **not yet run on a GPU** (torch cannot be imported on the development PC, so every torch path is
verified on Colab only). Nothing below is a result until the Colab cells print it.

## 1. What went wrong in v1

The v1 runs (`smoke_3k`, `main_10k` on Drive) scored 49.7% / 48.3% test accuracy with loss 0.69315 = ln 2: a model that learned nothing.

| Evidence in `summary.json` | Meaning |
|---|---|
| `precision: bf16` on a Tesla T4 | A T4 has no native bf16. It was emulated, and the reward was rounded to multiples of 2^-10 |
| val margin p10/p90 = exactly -/+0.0009765625 (= 2^-10), median 0.0 | Rewards were quantised: almost every pair was a tie, so accuracy sat at 50% |
| margin std 0.0003-0.0007, loss = ln 2 to 4 digits | Reward collapse: every response got the same score |
| `main_10k` trained 626 steps through the collapse | No guard existed to stop a dead run |
| (from the notebook) fp16 weights from transformers 5.x | AdamW updates smaller than the fp16 spacing were rounded away |

Two further design weaknesses, fixed in v2 even though they were not the main cause:
mean pooling over prompt + response (chosen and rejected share the whole prompt, so the signal was diluted), and no per-step visibility.

## 2. Targets (realistic)

85%+ on HH-RLHF is not reachable, so it is not the goal:

- The best public DeBERTa-v3-**large** reward model scores about **69%** on Anthropic RLHF
  ([OpenAssistant model card](https://huggingface.co/OpenAssistant/reward-model-deberta-v3-large-v2)).
- Human annotators agree with each other only about 63% of the time on this dataset (secondary source, unverified), and the
  labels are noisy. A base-size model reporting 85% here would indicate leakage.
- Measured on our test split: "always pick the longer answer" = **60.1%** (`longer_wins_baseline_test_acc`).

| Stage | Target | Meaning |
|---|---|---|
| Learning gate (3k pairs, val) | >= 57% | the pipeline learns at all |
| `main_10k` (test) | >= 62% | beats the length heuristic |
| `full_40k` (test) | 64-68% | the realistic ceiling for a base model |

If a higher number is wanted, the honest route is a second, cleaner or synthetic preference dataset (e.g. UltraFeedback), reported separately.

## 3. What changed

| File | Change |
|---|---|
| `src/models/reward_model.py` | New pooling modes. Default `cls_resp` = concat([CLS], mean over **response tokens only**). Reward still computed in fp32 outside autocast |
| `src/data/tokenization.py`, `dataset.py` | `build_pair_ids_ex` returns where the response starts; the collator emits `resp_mask` |
| `src/training/train.py` | Loss shown on every step (bar: step loss, EMA, GradScaler scale); logs `reward_std`/`grad_scale`; not-learning guard (best val acc < 0.54 at step 150 aborts); non-finite-loss guard; summary records pooling/lr and `beats_length_baseline` |
| `src/training/sanity.py` (new) | The 7-stage pre-flight ladder and learning gate |
| `configs/` | `base.yaml` (lr 1.5e-5 encoder / 2e-4 head, warmup 10%, 1 epoch), new `gate.yaml`, `full.yaml`; `main.yaml` now 1 epoch |
| `tests/test_pooling.py` (new), `tests/test_data.py` | Pooling maths by hand-computed values, collator mask, resp_start |
| `colab/PreferenceLab_Colab.ipynb` | Rebuilt around the ladder; outputs go to `runs_v2` so the v1 evidence is kept |

## 4. End-to-end pipeline and gates

Run the notebook top to bottom. Every gate must pass before the next, longer step.

1. **Setup** (sections 1-5): GPU check, upload the fresh zip (check `CODE VERSION`), install, unit tests (`pytest`), download data.
2. **Pre-flight ladder** (`sanity`, about 5 min). Stops at the first failing stage.
   - `env`: GPU present, fp16 on a T4
   - `model`: all parameters fp32, encoder looks pretrained
   - `data`: chosen != rejected, response region marked, [UNK] < 1%, truncation, decoded examples to eyeball
   - `init`: loss near ln 2, finite fp32 rewards, reward depends on the response
   - `grad`: finite non-zero gradients, GradScaler applies a step, parameters really change (catches the fp16-weights bug)
   - `overfit`: memorise 4 pairs, loss printed at **every step**, must reach < 0.15
3. **Learning gate** (`sanity --stages gate`, about 10-20 min): real training on 3,000 pairs, effective batch 16, validated every 25 steps.
   Pass = best val acc >= 0.57, val loss < 0.690, val margin std >= 0.02. Also prints measured speed and projected minutes for steps 5-6.
4. **Optional pooling bake-off** (`RUN_BAKEOFF`): `resp_mean` and `cls` against the default, gate-sized, pick by val accuracy.
5. **`main_10k`** (10,000 pairs, 1 epoch, 313 steps). Self-aborts if still at coin flip at step 150. Success = test acc above 60.1%.
6. **`full_40k`** (about 40,000 pairs, 1 epoch, about 1,250 steps, resumable). Only if step 5 learned.
7. **Evaluate and report**: test accuracy against the length baseline, ECE, length-bias numbers, then Best-of-N demo.

## 5. If a gate fails

| Symptom | Likely cause | Next move |
|---|---|---|
| `grad`: parameters do not change / all steps skipped | fp16 weights or fp16 overflow | `--set train.precision=fp32` (slower), check the `[model] parameter dtypes` line |
| `overfit` cannot memorise 4 pairs | optimisation broken | send me the per-step table; check lr and the pooling path |
| gate val acc < 0.57 but loss < 0.690 | learning, just slowly | bake-off pooling; try `train.lr_encoder=2.0e-5`; rerun the gate |
| gate val acc ~0.50, loss 0.693, margin std tiny | collapse again | `precision=fp32`, `lr_encoder=1.0e-5`, then `pooling=cls` |
| OOM | 6.8 GB peak was at batch 4 | `--set train.batch_size=2 train.grad_accum=16 model.gradient_checkpointing=true` |

The thresholds in `configs/gate.yaml` are engineering estimates, not tuned values; a borderline miss should be read, not just rerun.

## 6. Reporting

Report only what the Colab output shows. The headline is test accuracy **relative to the 60.1% length baseline**, with the
reward-margin spread and ECE. Whether v2 beats the baseline is not known until the gate and `main_10k` have run.
