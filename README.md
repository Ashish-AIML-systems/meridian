<div align="center">

<img src="docs/img/hero.svg" alt="Meridian: an ML observability console and a measured reward model" width="100%">

<!-- AUTO:BADGES:START -->
![console pages: 20](https://img.shields.io/badge/console_pages-20-2D4354?style=flat-square&labelColor=20212B) ![console data: generated demo](https://img.shields.io/badge/console_data-generated_demo-9E6752?style=flat-square&labelColor=20212B) ![reward model accuracy: 66.2%](https://img.shields.io/badge/reward_model_accuracy-66.2%25-FED7A5?style=flat-square&labelColor=20212B) ![model numbers: measured](https://img.shields.io/badge/model_numbers-measured-73766A?style=flat-square&labelColor=20212B) ![longer-answer rule: 60.1%](https://img.shields.io/badge/longer--answer_rule-60.1%25-534145?style=flat-square&labelColor=20212B) ![held-out pairs: 2,339](https://img.shields.io/badge/held--out_pairs-2%2C339-2D4354?style=flat-square&labelColor=20212B) ![trained in: 19 min on a free T4](https://img.shields.io/badge/trained_in-19_min_on_a_free_T4-9E6752?style=flat-square&labelColor=20212B)
<!-- AUTO:BADGES:END -->

**A dashboard is only as honest as its data.**
Meridian is an ML observability console where every number says whether it is *demo* or *measured*, shipped with a reward model that was actually built, broken, fixed and measured on a free GPU.

[The idea](#the-idea-in-20-seconds) ·
[The console](#the-console) ·
[The reward model](#the-reward-model-inside) ·
[What it found](#what-it-found) ·
[Quick start](#quick-start) ·
[Honest limits](#honest-limits)

</div>

---

## The idea in 20 seconds

Once models ship, teams need one place to watch traffic, latency, drift, data quality, experiments, versions and alerts. Demo dashboards usually fake it quietly. Meridian is built around the opposite rule:

> **Every number says where it came from.** The console runs on one deterministic, generated demo dataset and says so in a banner on every page. The only measured numbers belong to the reward model that comes with it. That model is evaluated offline, has no production telemetry, and the console shows an honest empty state wherever live metrics would go.

| Part | What it is | Where | Data |
|---|---|---|---|
| **Console** | A multi-page ML observability front end: vanilla JavaScript and [Apache ECharts](https://echarts.apache.org), no framework | [`dashboard/`](dashboard/) | Generated demo data (seeded, deterministic) |
| **Reward model** | DeBERTa-v3-base trained on Anthropic HH-RLHF to predict which of two answers a human prefers | [`src/`](src/) | Measured |

## The console

The console is a self-contained front end with one page per question a model owner asks. The numbers on every page come from the same seeded dataset, so a KPI, its chart and its table always agree.

<img src="docs/img/console-dashboard.png" alt="The Meridian operations dashboard in demo mode: KPIs, accuracy over time, model health and request volume" width="100%">

| Group | Pages |
|---|---|
| Overview | Dashboard · System Health |
| Model management | Model Registry · Model Versions · Deployments |
| Analytics | Model Performance · Data Drift · Data Quality · Feature Analytics · Prediction Analytics |
| Experimentation | Experiments · Training Runs · Model Comparison |
| Infrastructure | Inference Monitoring · API & Endpoints · Pipelines · Logs |
| Management | Alerts & Incidents · Reports · Settings |

<img src="docs/img/console-data-drift.png" alt="The Data Drift page: a feature-by-day PSI heatmap, severity breakdown, reference versus current distribution and a PSI trend" width="100%">

**How it is built.** Pages never read data directly; they only call `M.Api.<name>(filters)`. In demo mode that resolves against the seeded dataset. Connecting a real backend means replacing one file, [`dashboard/src/adapters/api.js`](dashboard/src/adapters/api.js), so each method returns the same shape the demo query returns today.

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#2D4354','primaryTextColor':'#FED7A5','primaryBorderColor':'#9E6752','lineColor':'#73766A','fontSize':'15px'}}}%%
flowchart LR
    P["20 pages<br/>dashboard/src/pages"] --> A["M.Api<br/>one adapter file"]
    A -->|"demo mode (today)"| Q["M.Q queries<br/>pure functions"]
    Q --> S["seeded demo dataset<br/>deterministic, no Math.random"]
    A -.->|"your backend (not built)"| B["fetch /api/name<br/>same response shapes"]
```

Six colours carry the same meaning on every page ([`dashboard/DESIGN.md`](dashboard/DESIGN.md)):

| Colour | Meaning |
|---|---|
| Slate `#2D4354` | primary series, current or production |
| Olive `#73766A` | healthy, data quality, reference series |
| Peach `#FED7A5` | selection, highlights, warnings |
| Terracotta `#9E6752` | drift, errors, degradation, challengers |
| Mauve `#534145` | experiments, previous versions |
| Ink `#20212B` | text and dark analytical panels |

Things the console deliberately does **not** pretend to do: deploy and rollback buttons are disabled (they need a backend and a role), alert acknowledgements live only in your browser's local storage, and the page needs internet access for the font and the ECharts CDN.

## The reward model inside

Among the registered models is one real one. A reward model is the judge inside RLHF: given a prompt and two answers, it scores each and the higher score is its pick. This one was trained from scratch and measured, and it appears in the console as *offline only* with a **Measured** marker.

<img src="docs/img/console-reward-model.png" alt="The Model Registry page for the reward model: measured accuracy, validation accuracy, test loss and lift over the longer-answer baseline, with an honest 'no production telemetry' empty state" width="100%">

<img src="docs/img/pipeline.svg" alt="Animated pipeline: pair, encode, pool, reward head, Bradley-Terry loss" width="100%">

| # | Stage | What it does | Code |
|---|---|---|---|
| 1 | **Pair** | Each row is a prompt with a chosen and a rejected answer from [Anthropic HH-RLHF](https://huggingface.co/datasets/Anthropic/hh-rlhf) (`helpful-base`). Whole prompts, not rows, are assigned to train, validation or test, and any training prompt that appears in test is removed. | [`src/data/`](src/data/) |
| 2 | **Encode** | `microsoft/deberta-v3-base`, fully fine-tuned, reads each answer in the context of its prompt. | [`src/models/reward_model.py`](src/models/reward_model.py) |
| 3 | **Pool** | The `[CLS]` state is joined with the mean over the *response* tokens only. Chosen and rejected share the whole prompt, so a plain average over everything dilutes the part that differs. | `pool_hidden` in the same file |
| 4 | **Reward** | A small MLP head turns the pooled vector into one scalar, computed in fp32 outside autocast. | same |
| 5 | **Loss** | `L = -log sigmoid(r_chosen - r_rejected)`, the Bradley-Terry loss, written by hand. | [`src/training/loss.py`](src/training/loss.py) |

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#2D4354','primaryTextColor':'#FED7A5','primaryBorderColor':'#9E6752','lineColor':'#73766A','fontSize':'15px'}}}%%
flowchart LR
    D["HH-RLHF pairs<br/>prompt, chosen, rejected"] --> S["Prompt-level split<br/>test prompts never in training"]
    S --> L["Pre-flight ladder<br/>can it learn at all?"]
    L -->|any FAIL| X["Stop and fix<br/>no training started"]
    L -->|all pass| G["Learning gate<br/>3,000 real pairs"]
    G -->|"below the bar"| X
    G -->|passes| T["Training run<br/>10,000 pairs, 1 epoch"]
    T --> E["Best checkpoint by validation<br/>test set scored once"]
    T -.->|"collapse or not learning"| A["Guard stops the run early"]
```

## What it found

<img src="docs/img/accuracy.svg" alt="Bars of held-out test accuracy: two failed first attempts near 50 percent, the longer-answer rule, and the Meridian reward model" width="100%">

<img src="docs/img/curves.svg" alt="Validation accuracy against training pairs seen for the gate run and the main run" width="100%">

<!-- AUTO:NUMBERS:START -->
| Measure | Value |
|---|---|
| Console | 20 pages · one seeded demo dataset (labelled as demo in the UI) |
| Reward model: test accuracy | **66.2%** (95% interval ±1.9 points, n = 2,339) |
| “Longer answer wins” rule, same pairs | 60.1% · the model leads by 6.1 points |
| Test loss / calibration error (ECE) | 0.598 (coin flip = 0.693) / 0.021 |
| Mean reward margin, chosen minus rejected | +0.44 |
| Validation accuracy at the selected checkpoint | 68.6% (step 250 of 313, 1,000 pairs) |
| Training | 10,000 pairs · 1 epoch · 313 steps · batch 32 · Tesla T4 · fp16 · 19 min · peak 8.19 GB |
| Learning gate (3,000 pairs) | 67.8% validation; test 62.6% on a 500-pair sample (noisy) |
| First attempt (v1), test accuracy | 49.7% (3,000 pairs) and 48.3% (10,000 pairs), loss 0.6931 = ln 2 |
| Pre-flight ladder | 25 checks passed, 1 heuristic warning; then 6 gate checks passed |
| Python test functions | 43 |
<!-- AUTO:NUMBERS:END -->

How to read this:

- The trivial rule "the longer answer wins" already scores about 60% on these pairs, so that is the bar to clear, not 50%.
- Preference labels are noisy, which caps achievable accuracy. For context, the OpenAssistant DeBERTa-v3-**large** reward model reports about 69% on an Anthropic RLHF validation split ([model card](https://huggingface.co/OpenAssistant/reward-model-deberta-v3-large-v2)). That is a different split, so it is a ballpark and not a head-to-head.
- This is a single run with a single seed. Variation between seeds has not been measured.
- The test set was scored once, on the checkpoint chosen by validation accuracy. No hyperparameters were tuned on the test set.

### The first attempt failed, and why that matters

The first runs scored coin-flip accuracy with the loss stuck at exactly ln 2 = 0.6931: a model that learned nothing, after hours of training.

Confirmed from the v1 run summaries: bf16 was used on a T4 GPU, which has no native bf16, so it was emulated. The reward margins were tiny (standard deviation below 0.001) and sat on a coarse grid; in the 3,000-pair run the 10th and 90th percentiles were exactly -2^-10 and +2^-10 and the median exactly 0. That is the signature of rounding, not of a trained model. The 10,000-pair run also trained to the end, because nothing stopped a dead run.

Fixed in v2 at the same time, without isolating how much each one mattered:

- Pretrained weights are forced to fp32. transformers 5.x defaults to the checkpoint's own fp16, where small optimizer updates are rounded away.
- Mean pooling over the whole sequence was replaced by the response-aware pooling above.
- Training guards plus a pre-flight ladder, so a run that cannot learn fails in minutes instead of after hours.

<img src="docs/img/ladder.svg" alt="Seven pre-flight stages with their pass counts, and the loss falling at every step while the model memorises four pairs" width="100%">

The ladder is [`src/training/sanity.py`](src/training/sanity.py). The full story and evidence are in [`PLAN.md`](PLAN.md). The raw numbers behind every chart are in [`results/`](results/).

<img src="docs/img/console-experiment.png" alt="The Experiments page for the reward model v2 run: best run, outcomes, final metric by run against the longer-answer baseline, and what worked" width="100%">

## Quick start

**The console** needs only Node.js (built and checked with v24). Nothing to install.

```bash
cd dashboard
node build.js                  # writes dist/index.html (standalone) and dist/artifact.html
start dist/index.html          # macOS: open dist/index.html   Linux: xdg-open dist/index.html
node tools/pagecheck.js        # logic check of all 20 pages across environments and ranges, no browser
node tools/shot.js dashboard   # headless-Edge screenshot (Windows) into dist/shots/
```

**The reward model** trains on a free Colab T4. Build the code bundle, upload it, and run [`colab/PreferenceLab_Colab.ipynb`](colab/PreferenceLab_Colab.ipynb) top to bottom:

```bash
python colab/make_zip.py       # writes dist/preferencelab_colab.zip
```

The commands the notebook runs (outputs go to Google Drive):

```bash
python -m src.utils.download --config configs/gate.yaml
python -m src.training.sanity --config configs/gate.yaml --output-root <dir>                  # ladder, stages 1-6
python -m src.training.sanity --config configs/gate.yaml --output-root <dir> --stages gate    # learning gate
python -m src.training.train  --config configs/main.yaml --output-root <dir>                  # main_10k
```

Torch-free tests (data parsing, splitting, metrics, config) also run locally. The rest need torch and run on Colab.

```bash
python -m pytest tests/test_data.py tests/test_metrics.py tests/test_config.py
```

Run details for reproducibility: Colab Tesla T4 (14.6 GB), torch 2.14.1+cu130, transformers 5.24.0, training and split seed 42, dataset commit `09be8c5bbc57cb3887f3a9732ad6aa7ec602a1fa`, model snapshot `8ccc9b6f36199bec6961081d44eb72fb3f7353f3`. The same facts are in [`results/main_10k/run_info.json`](results/main_10k/run_info.json).

## Repository map

| Path | What it is |
|---|---|
| [`dashboard/`](dashboard/) | The Meridian console: [`src/`](dashboard/src/), [`DESIGN.md`](dashboard/DESIGN.md) (colour and page contract), [`build.js`](dashboard/build.js), [`tools/`](dashboard/tools/) |
| [`src/`](src/) | The reward model: data pipeline, model, training loop, ladder, evaluation, inference |
| [`configs/`](configs/) | `base.yaml` plus run presets (`gate`, `smoke`, `main`, `scale`, `full`, `overfit`) |
| [`colab/`](colab/) | The Colab notebook and the code-bundle builder |
| [`results/`](results/) | Committed measurements the README is built from, including the failed v1 runs |
| [`tests/`](tests/) | Unit tests (some need torch) |
| [`docs/img/`](docs/img/) | Generated SVGs and the console screenshots |
| [`scripts/build_readme.py`](scripts/build_readme.py) | The README generator |
| [`PLAN.md`](PLAN.md) | Why v1 failed and the v2 plan |

## Honest limits

- **Console data is generated demo data.** There is no live telemetry behind it. The screenshots above are of the demo build and are static images, not regenerated automatically.
- **The reward model has no production telemetry.** It is evaluated offline only, so its operational pages show empty states by design.
- **No backend exists.** Deploy, promote and rollback are intentionally not working buttons. The adapter is the documented place to connect one.
- **One run, one seed, one dataset (helpfulness only).** Results may not transfer to other domains, and seed variation is unmeasured.
- **The gate's test number comes from a 500-pair sample** and is noisy; the headline number is from the full 2,339-pair test split.
- **Length effects have not been analysed for this model.** The result is compared against a length rule, but how much the model itself favours long answers has not been studied.
- **Not implemented** (empty placeholder files exist): the TF-IDF baseline (`src/models/baseline.py`), length-bias and robustness analysis (`src/evaluation/bias_analysis.py`, `robustness.py`), a Streamlit app (`app/streamlit_app.py`) and the analysis notebooks. Also not done: a FastAPI service, cross-dataset evaluation, multi-seed runs, scaling runs (the `scale` and `full` presets exist but were not run), human evaluation, and a Best-of-N demo on the trained model (the `RewardScorer` for it exists in [`src/inference/predict.py`](src/inference/predict.py)).
- A reward score is a learned preference signal, not a measure of factual correctness or safety, and should not be the sole decision-maker in high-impact settings. Respect the dataset's license and terms.

## Keeping this page current

The numbers, badges and charts above are generated, not typed. [`scripts/build_readme.py`](scripts/build_readme.py) reads [`results/`](results/) and rewrites the animated SVGs in [`docs/img/`](docs/img/) plus the blocks between the `AUTO` markers in this file.

```bash
python scripts/build_readme.py           # refresh after new results
python scripts/build_readme.py --check   # exit 1 if the README is stale
```

The [README refresh workflow](.github/workflows/readme-refresh.yml) runs the generator whenever results or the generator change on `main`, and commits the refreshed page. Edit the prose freely; do not edit between the `AUTO` markers or inside `docs/img/*.svg`.

<!-- AUTO:RUN_ID:START -->
<sub>Generated by <code>scripts/build_readme.py</code> from <code>results/</code> and <code>dashboard/src/pages/</code> (results/main_10k/summary.json sha256 <code>d0bfb4b4dc95…</code>). Edit the text outside the AUTO markers; everything between them is rewritten.</sub>
<!-- AUTO:RUN_ID:END -->

## Credits and naming

Built by [Ashish-AIML-systems](https://github.com/Ashish-AIML-systems). **Meridian** is the product name. The reward model keeps its working name *PreferenceLab* in a few functional places (the Colab Drive folder, `preferencelab_colab.zip`, the registry id `preferencelab-reward`), so existing paths and links keep working.
