# ruff: noqa: E501
"""Regenerate the data-driven parts of README.md from the repository's own result files.

Every number and chart the README shows comes from files committed in this repository
(`results/`, `dashboard/src/pages/`, `tests/`). Nothing is typed in by hand, so the README cannot drift away
from the measured results.

    python scripts/build_readme.py           rewrite docs/img/*.svg and the AUTO blocks in README.md
    python scripts/build_readme.py --check   change nothing; exit 1 if the README is stale (CI)

Standard library only and deterministic (no timestamps), so a rerun on the same results writes the same bytes.
The animations are plain SVG (CSS keyframes and SMIL), which GitHub renders inside README images without JavaScript.
The console screenshots (docs/img/console-*.png) are NOT generated here: they are taken with
`node dashboard/tools/shot.js` and committed.
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import re
import sys
from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "docs" / "img"
README = ROOT / "README.md"
RES = ROOT / "results"

# ---------------------------------------------------------------- palette (the six Meridian colours + tints)
INK, PLUM, SLATE, SAGE, CREAM, CLAY = "#20212B", "#534145", "#2D4354", "#73766A", "#FED7A5", "#9E6752"
CLAY2 = "#C99480"  # lighter terracotta for text and thin strokes on dark backgrounds
SLATE2 = "#5E8AA6"  # lighter slate for strokes on dark backgrounds
BG0, BG1 = INK, "#2b2933"
CARD, LINE = "#262935", "#3e4553"
TEXT, MUTE = "#f4ebdd", "#a9a89c"
SANS = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
BASE_CSS = (
    f"text{{font-family:{SANS}}}.m{{font-family:{MONO}}}"
    "@media (prefers-reduced-motion:reduce){*{animation:none!important}}"
)


# ---------------------------------------------------------------- facts
def _json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _csv(path: Path) -> list[dict[str, float]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return [{k: float(v) for k, v in row.items()} for row in csv.DictReader(handle)]


@dataclass(frozen=True)
class Facts:
    v2: dict[str, Any]
    v2info: dict[str, Any]
    v2curve: list[dict[str, float]]
    gate: dict[str, Any]
    gate_info: dict[str, Any]
    gate_curve: list[dict[str, float]]
    v1_smoke: dict[str, Any]
    v1_main: dict[str, Any]
    v1info: dict[str, Any]
    ladder: dict[str, Any]
    pages: int
    tests: int
    sha: str

    @property
    def acc(self) -> float:
        return self.v2["test"]["acc"]

    @property
    def base(self) -> float:
        return self.v2["longer_wins_baseline_test_acc"]

    @property
    def n_test(self) -> int:
        return int(self.v2info["n_test_pairs"])

    @property
    def minutes(self) -> float:
        return self.v2["train_seconds_this_session"] / 60

    def ci(self, p: float, n: int | None = None) -> float:
        """Half-width of a 95% normal-approximation interval for a proportion measured on n pairs."""
        return 1.96 * math.sqrt(p * (1 - p) / (n or self.n_test))


def load() -> Facts:
    tests = sum(
        len(re.findall(r"^\s*(?:async\s+)?def test_", p.read_text(encoding="utf-8"), re.M))
        for p in (ROOT / "tests").rglob("*.py")
    )
    summary = RES / "main_10k" / "summary.json"
    return Facts(
        v2=_json(summary),
        v2info=_json(RES / "main_10k" / "run_info.json"),
        v2curve=_csv(RES / "main_10k" / "val_curve.csv"),
        gate=_json(RES / "gate_3k" / "summary.json"),
        gate_info=_json(RES / "gate_3k" / "run_info.json"),
        gate_curve=_csv(RES / "gate_3k" / "val_curve.csv"),
        v1_smoke=_json(RES / "v1_failed" / "smoke_3k_summary.json"),
        v1_main=_json(RES / "v1_failed" / "main_10k_summary.json"),
        v1info=_json(RES / "v1_failed" / "run_info.json"),
        ladder=_json(RES / "ladder" / "ladder_summary.json"),
        pages=len(list((ROOT / "dashboard" / "src" / "pages").glob("*.js"))),
        tests=tests,
        sha=hashlib.sha256(summary.read_bytes().replace(b"\r\n", b"\n")).hexdigest(),
    )


def pct(x: float, digits: int = 1) -> str:
    return f"{x * 100:.{digits}f}%"


def esc(s: str) -> str:
    return escape(s, quote=True)


# ---------------------------------------------------------------- svg helpers
def svg(w: int, h: int, body: str, css: str, title: str, desc: str, defs: str = "") -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
        f'role="img" aria-labelledby="t d">\n<title id="t">{esc(title)}</title>'
        f'<desc id="d">{esc(desc)}</desc>\n<defs>{defs}</defs>\n<style>{BASE_CSS}{css}</style>\n'
        f"{body}\n</svg>\n"
    )


def bg(w: int, h: int) -> str:
    return (
        f'<rect width="{w}" height="{h}" rx="22" fill="url(#bgg)"/>'
        f'<rect x=".75" y=".75" width="{w - 1.5}" height="{h - 1.5}" rx="21.5" fill="none" stroke="{LINE}" stroke-width="1.5"/>'
    )


DEFS_COMMON = (
    f'<linearGradient id="bgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{BG0}"/><stop offset="1" stop-color="{BG1}"/></linearGradient>'
    '<filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
)

GROW_CSS = (
    ".seg{transform-box:fill-box;transform-origin:left center;animation:grow 8s ease-out infinite backwards;animation-delay:var(--d)}"
    "@keyframes grow{0%{transform:scaleX(0);opacity:1}22%{transform:scaleX(1)}88%{transform:scaleX(1);opacity:1}100%{transform:scaleX(1);opacity:0}}"
    ".lbl{animation:lbl 8s ease-out infinite backwards;animation-delay:var(--d)}"
    "@keyframes lbl{0%,16%{opacity:0}30%{opacity:1}88%{opacity:1}100%{opacity:0}}"
)


def pill(x: float, y: float, w: float, text: str, fill: str, ink: str, size: int = 12) -> str:
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="22" rx="11" fill="{fill}"/>'
        f'<text x="{x + w / 2}" y="{y + 15.5}" font-size="{size}" font-weight="700" text-anchor="middle" fill="{ink}">{esc(text)}</text>'
    )


# ---------------------------------------------------------------- hero
def hero(f: Facts) -> str:
    w, h = 1200, 440
    lines = [
        f"> console: {f.pages} pages on one seeded demo dataset",
        f"> reward model: {pct(f.acc)} on {f.n_test:,} held-out pairs",
        "> every number is labelled: demo or measured",
    ]
    cycle, cw = 15.0, 10.2
    typed = ""
    for i, text in enumerate(lines):
        width = round(len(text) * cw, 1)
        s = i * 5.0
        kt = ";".join(f"{v:.4f}" for v in (0, s / cycle, (s + 1.9) / cycle, (s + 4.3) / cycle, (s + 4.6) / cycle, 1))
        typed += (
            f'<clipPath id="ty{i}"><rect x="84" y="276" height="30" width="0"><animate attributeName="width" dur="{cycle}s" repeatCount="indefinite" values="0;0;{width};{width};0;0" keyTimes="{kt}"/></rect></clipPath>'
            f'<text class="m" x="84" y="298" font-size="17" fill="{CREAM}" textLength="{width}" lengthAdjust="spacing" clip-path="url(#ty{i})">{esc(text)}</text>'
            f'<rect x="84" y="281" width="9" height="20" fill="{CREAM}" class="caret"><animate attributeName="x" dur="{cycle}s" repeatCount="indefinite" values="84;84;{84 + width};{84 + width};84;84" keyTimes="{kt}"/></rect>'
        )
    # right: a demo time-series with a drift episode and a sweeping meridian line
    px, py, pw, ph = 780, 66, 360, 258
    pts = []
    for i in range(41):
        x = px + 22 + i * (pw - 44) / 40
        y = py + 150 - 26 * math.sin(i / 5.0) - 9 * math.sin(i / 1.7)
        if 27 <= i <= 35:
            y -= 3.4 * (i - 26) if i <= 31 else 3.4 * (36 - i)
        pts.append((round(x, 1), round(y, 1)))
    d_all = "M" + " L".join(f"{x} {y}" for x, y in pts)
    d_drift = "M" + " L".join(f"{x} {y}" for x, y in pts[27:36])
    x_a, x_b = pts[27][0], pts[35][0]
    chart = (
        f'<rect x="{px}" y="{py}" width="{pw}" height="{ph}" rx="16" fill="{CARD}" stroke="{LINE}"/>'
        f'<text class="m" x="{px + 20}" y="{py + 30}" font-size="12" fill="{MUTE}">feature drift · PSI</text>'
        + pill(px + pw - 100, py + 14, 80, "demo data", CREAM, INK, 11)
        + f'<line x1="{px + 20}" y1="{py + 196}" x2="{px + pw - 20}" y2="{py + 196}" stroke="{LINE}"/>'
        + f'<rect x="{x_a}" y="{py + 56}" width="{x_b - x_a}" height="140" fill="{CLAY2}" opacity=".14" class="band"/>'
        + f'<path d="{d_all}" fill="none" stroke="{CREAM}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" opacity=".92"/>'
        + f'<path d="{d_drift}" fill="none" stroke="{CLAY2}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round" filter="url(#glow)"/>'
        + f'<g><animateTransform attributeName="transform" type="translate" values="{px + 22} 0;{px + pw - 22} 0;{px + 22} 0" dur="8s" repeatCount="indefinite" calcMode="linear"/>'
        + f'<rect x="-1" y="{py + 50}" width="2" height="156" fill="{CREAM}" filter="url(#glow)"/>'
        + f'<circle cx="0" cy="{py + 50}" r="5" fill="{CREAM}"/></g>'
        + f'<text class="m" x="{px + 20}" y="{py + 232}" font-size="12" fill="{MUTE}">the meridian line: where measured meets expected</text>'
    )
    chips_data = [
        (str(f.pages), "console pages", CREAM),
        (pct(f.acc), "test accuracy", CLAY2),
        (pct(f.base), "length baseline", SAGE),
        (f"{f.minutes:.0f} min", "on a free T4", SLATE2),
    ]
    chips = ""
    for i, (num, label, color) in enumerate(chips_data):
        x = 64 + i * 276
        chips += (
            f'<g><rect x="{x}" y="354" width="258" height="62" rx="31" fill="{CARD}" stroke="{LINE}"/>'
            f'<circle cx="{x + 30}" cy="385" r="7" fill="{color}"/>'
            f'<text x="{x + 50}" y="394" font-size="26" font-weight="800" fill="{TEXT}">{esc(num)}</text>'
            f'<text x="{x + 62 + 15.8 * len(num)}" y="393" font-size="12.5" fill="{MUTE}">{esc(label)}</text></g>'
        )
    body = (
        bg(w, h)
        + f'<text class="m" x="64" y="84" font-size="13" letter-spacing="3" fill="{CLAY2}">ML OBSERVABILITY · A MEASURED REWARD MODEL</text>'
        + '<text x="62" y="170" font-size="88" font-weight="800" fill="url(#tg)">Meridian</text>'
        + f'<text x="64" y="212" font-size="26" font-weight="600" fill="{TEXT}">See what your models are doing. Know what was measured.</text>'
        + f'<text x="64" y="244" font-size="16" fill="{MUTE}">An observability console, and a reward model built and tested inside it.</text>'
        + f'<rect x="64" y="266" width="660" height="50" rx="25" fill="#191a22" stroke="{LINE}"/>'
        + typed
        + chart
        + chips
    )
    defs = DEFS_COMMON + f'<linearGradient id="tg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="{CREAM}"/><stop offset="1" stop-color="{CLAY2}"/></linearGradient>'
    css = (
        ".caret{animation:blink 1s steps(2) infinite}@keyframes blink{50%{opacity:0}}"
        ".band{animation:band 3.4s ease-in-out infinite}@keyframes band{0%,100%{opacity:.06}50%{opacity:.22}}"
    )
    return svg(w, h, body, css, "Meridian", "Project name with typed highlights, a demo drift chart crossed by a sweeping line, and four headline figures.", defs)


# ---------------------------------------------------------------- pipeline
def _icon(kind: str, x: float, y: float, color: str) -> str:
    g = f'<g transform="translate({x} {y})" fill="none" stroke="{color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
    if kind == "pair":
        g += f'<rect x="0" y="0" width="26" height="9" rx="4.5"/><rect x="0" y="15" width="26" height="9" rx="4.5" stroke-opacity=".55"/><circle r="3" cx="6" cy="4.5" fill="{color}" stroke="none"><animate attributeName="cx" values="6;20;6" dur="3s" repeatCount="indefinite"/></circle>'
    elif kind == "encode":
        g += "".join(
            f'<rect x="{i * 9}" y="{10 - 4 * (i % 2)}" width="7" height="{14 + 4 * (i % 2)}" rx="2"><animate attributeName="height" values="{14 + 4 * (i % 2)};{22 - 4 * (i % 2)};{14 + 4 * (i % 2)}" dur="{1.8 + i * 0.3}s" repeatCount="indefinite"/></rect>'
            for i in range(3)
        )
    elif kind == "pool":
        g += f'<path d="M0 4h26M3 12h20M7 20h12"/><circle cx="13" cy="26" r="2.5" fill="{color}" stroke="none"><animate attributeName="opacity" values="1;.2;1" dur="2s" repeatCount="indefinite"/></circle>'
    elif kind == "reward":
        g += '<circle cx="13" cy="13" r="12"/><path d="M13 13l7-6"><animateTransform attributeName="transform" type="rotate" values="-30 13 13;40 13 13;-30 13 13" dur="3.6s" repeatCount="indefinite"/></path>'
    else:
        g += f'<path d="M0 20c6 0 8-16 13-16s7 16 13 16"/><circle r="3" fill="{color}" stroke="none"><animateMotion dur="3s" repeatCount="indefinite" path="M0 20c6 0 8-16 13-16s7 16 13 16"/></circle>'
    return g + "</g>"


def pipeline(f: Facts) -> str:
    w, h = 1300, 400
    boxes = [
        ("1", "Pair", ["prompt + two answers", f"{f.v2['n_train_pairs']:,} training pairs", "split by whole prompt"], "test prompts never trained on", CREAM, "pair"),
        ("2", "Encode", ["DeBERTa-v3-base", f"{f.v2info['parameters'] / 1e6:.0f}M parameters", "fully fine-tuned"], "shared by both answers", SLATE2, "encode"),
        ("3", "Pool", ["[CLS] state, plus the", "mean of the response", "tokens only"], f"pooling = {f.v2['pooling']}", CLAY2, "pool"),
        ("4", "Reward", ["small MLP head", "one scalar per answer", "computed in fp32"], "r_chosen, r_rejected", SAGE, "reward"),
        ("5", "Loss", ["-log sigmoid(r_c - r_r)", "Bradley-Terry", "chosen up, rejected down"], f"{f.v2['epochs']} epoch · {f.v2['total_steps']} steps", CREAM, "loss"),
    ]
    out, bw, gap, x0, y = "", 216, 30, 40, 96
    for i, (n, title, lines, metric, color, icon) in enumerate(boxes):
        x = x0 + i * (bw + gap)
        out += (
            f'<g><rect x="{x}" y="{y}" width="{bw}" height="196" rx="22" fill="{CARD}" stroke="{color}" stroke-opacity=".7" stroke-width="1.5"/>'
            f'<circle cx="{x + 28}" cy="{y + 32}" r="13" fill="{color}"/><text x="{x + 28}" y="{y + 37}" font-size="14" font-weight="800" text-anchor="middle" fill="{INK}">{n}</text>'
            f'<text x="{x + 52}" y="{y + 38}" font-size="19" font-weight="700" fill="{TEXT}">{esc(title)}</text>'
        )
        for j, line in enumerate(lines):
            out += f'<text x="{x + 20}" y="{y + 84 + j * 22}" font-size="13.5" fill="{MUTE}">{esc(line)}</text>'
        out += f'<text class="m" x="{x + 20}" y="{y + 176}" font-size="11.5" fill="{color}">{esc(metric)}</text>'
        out += _icon(icon, x + bw - 48, y + 18, color) + "</g>"
    track = f"M{x0} {y + 62}H{x0 + 5 * bw + 4 * gap}"
    dots = "".join(
        f'<circle r="5.5" fill="{CREAM}" filter="url(#glow)"><animateMotion dur="9s" begin="{b}s" repeatCount="indefinite" path="{track}"/></circle>'
        for b in (0, 3, 6)
    )
    body = (
        bg(w, h)
        + f'<text x="40" y="52" font-size="22" font-weight="700" fill="{TEXT}">How a pair of answers becomes a training signal</text>'
        + f'<text x="40" y="76" font-size="13.5" fill="{MUTE}">The same encoder reads the chosen and the rejected answer. Only the answer text differs, so the score gap is what the model learns.</text>'
        + f'<path d="{track}" fill="none" stroke="{LINE}" stroke-width="2" stroke-dasharray="3 7" transform="translate(0 0)"/>'
        + out
        + dots
        + f'<text class="m" x="40" y="352" font-size="12.5" fill="{MUTE}">P(chosen preferred) = sigmoid(r_chosen - r_rejected)   ·   mixed precision: fp16 autocast with fp32 master weights   ·   source: src/models/reward_model.py</text>'
        + f'<text class="m" x="40" y="376" font-size="12.5" fill="{MUTE}">trained on Anthropic HH-RLHF helpful-base · {f.v2info["n_val_pairs"]:,} validation pairs · {f.n_test:,} held-out test pairs</text>'
    )
    return svg(w, h, body, "", "Reward model pipeline", "Five stages: pair, encode, pool, reward head, Bradley-Terry loss.", DEFS_COMMON)


# ---------------------------------------------------------------- accuracy bars (v1 vs rule vs v2)
def accuracy(f: Facts) -> str:
    w, h = 1100, 440
    rows = [
        ("v1 first attempt", f"{f.v1_smoke['n_train_pairs']:,} pairs", f.v1_smoke["test"]["acc"], CLAY, "not learning"),
        ("v1 first attempt", f"{f.v1_main['n_train_pairs']:,} pairs", f.v1_main["test"]["acc"], CLAY, "not learning"),
        ("“Longer answer wins”", "no model, a rule", f.base, SAGE, "the bar to clear"),
        ("Meridian reward model", f"{f.v2['n_train_pairs']:,} pairs", f.acc, CREAM, "measured"),
    ]
    x0, x1, axis_max = 300, 1000, 0.8
    sx = (x1 - x0) / axis_max
    body = (
        bg(w, h)
        + f'<text x="40" y="50" font-size="22" font-weight="700" fill="{TEXT}">Held-out test accuracy</text>'
        + f'<text x="40" y="74" font-size="13.5" fill="{MUTE}">{f.n_test:,} test pairs; no test prompt appears in training. Whiskers are 95% intervals.</text>'
    )
    for t in (0.0, 0.2, 0.4, 0.6, 0.8):
        x = x0 + t * sx
        body += f'<line x1="{x}" y1="104" x2="{x}" y2="352" stroke="{LINE}" stroke-opacity=".6"/><text x="{x}" y="374" font-size="12" text-anchor="middle" fill="{MUTE}">{int(t * 100)}%</text>'
    xc = x0 + 0.5 * sx
    body += (
        f'<line x1="{xc}" y1="98" x2="{xc}" y2="352" stroke="{CREAM}" stroke-width="1.5" stroke-dasharray="5 5"/>'
        f'<text class="m" x="{xc + 8}" y="96" font-size="11.5" fill="{CREAM}">coin flip 50%</text>'
    )
    for i, (name, sub, val, color, note) in enumerate(rows):
        y = 120 + i * 58
        d = f"{i * 0.35:.2f}s"
        bar_w = val * sx
        err = f.ci(val) * sx
        body += (
            f'<text x="40" y="{y + 15}" font-size="15" font-weight="600" fill="{TEXT}">{esc(name)}</text>'
            f'<text x="40" y="{y + 33}" font-size="12" fill="{MUTE}">{esc(sub)}</text>'
            f'<rect class="seg" style="--d:{d}" x="{x0}" y="{y}" width="{bar_w:.1f}" height="34" rx="17" fill="{color}"/>'
            f'<g class="lbl" style="--d:{d}"><line x1="{x0 + bar_w - err:.1f}" y1="{y + 17}" x2="{x0 + bar_w + err:.1f}" y2="{y + 17}" stroke="{INK}" stroke-width="2" stroke-opacity=".75"/>'
            f'<line x1="{x0 + bar_w - err:.1f}" y1="{y + 10}" x2="{x0 + bar_w - err:.1f}" y2="{y + 24}" stroke="{INK}" stroke-width="2" stroke-opacity=".75"/>'
            f'<line x1="{x0 + bar_w + err:.1f}" y1="{y + 10}" x2="{x0 + bar_w + err:.1f}" y2="{y + 24}" stroke="{INK}" stroke-width="2" stroke-opacity=".75"/>'
            f'<text x="{x0 + bar_w + err + 12:.1f}" y="{y + 23}" font-size="17" font-weight="800" fill="{TEXT}">{pct(val)}</text>'
            f'<text class="m" x="{x0 + bar_w + err + 76:.1f}" y="{y + 22}" font-size="11.5" fill="{MUTE}">{esc(note)}</text></g>'
        )
    body += f'<text class="m" x="40" y="414" font-size="12" fill="{MUTE}">v1 = the first runs, before the fixes (results/v1_failed). v2 = results/main_10k, one run, seed 42.</text>'
    return svg(w, h, body, GROW_CSS, "Test accuracy", f"Bars: v1 {pct(f.v1_smoke['test']['acc'])} and {pct(f.v1_main['test']['acc'])}, longer-answer rule {pct(f.base)}, Meridian reward model {pct(f.acc)}.", DEFS_COMMON)


# ---------------------------------------------------------------- learning curves
def curves(f: Facts) -> str:
    w, h = 1100, 460
    gx0, gx1, gy0, gy1 = 100, 1030, 100, 352
    xmax, ymin, ymax = 10_000, 0.45, 0.72
    X = lambda pairs: gx0 + pairs / xmax * (gx1 - gx0)  # noqa: E731
    Y = lambda v: gy1 - (v - ymin) / (ymax - ymin) * (gy1 - gy0)  # noqa: E731
    series = [
        ("gate · 3,000 pairs", f.gate_curve, f.gate["effective_batch_pairs"], CLAY2, 0.0),
        ("main run · 10,000 pairs", f.v2curve, f.v2["effective_batch_pairs"], CREAM, 0.6),
    ]
    body = (
        bg(w, h)
        + f'<text x="40" y="50" font-size="22" font-weight="700" fill="{TEXT}">Validation accuracy while training</text>'
        + f'<text x="40" y="74" font-size="13.5" fill="{MUTE}">{f.v2["val_at_best"]["n_pairs"]:,} validation pairs, x axis = training pairs seen. Both runs are far above a coin flip from the first check.</text>'
    )
    for v in (0.5, 0.6, 0.7):
        body += f'<line x1="{gx0}" y1="{Y(v):.1f}" x2="{gx1}" y2="{Y(v):.1f}" stroke="{LINE}" stroke-opacity=".7"/><text x="{gx0 - 12}" y="{Y(v) + 4:.1f}" font-size="12" text-anchor="end" fill="{MUTE}">{int(v * 100)}%</text>'
    for p in (0, 2500, 5000, 7500, 10000):
        body += f'<text x="{X(p):.1f}" y="{gy1 + 24}" font-size="12" text-anchor="middle" fill="{MUTE}">{p:,}</text>'
    body += (
        f'<line x1="{gx0}" y1="{Y(0.5):.1f}" x2="{gx1}" y2="{Y(0.5):.1f}" stroke="{CREAM}" stroke-width="1.5" stroke-dasharray="5 5"/>'
        f'<text class="m" x="{gx1 - 4}" y="{Y(0.5) - 8:.1f}" font-size="11.5" text-anchor="end" fill="{CREAM}">coin flip</text>'
        f'<text class="m" x="{(gx0 + gx1) / 2}" y="{gy1 + 48}" font-size="12" text-anchor="middle" fill="{MUTE}">training pairs seen</text>'
    )
    for name, rows, batch, color, delay in series:
        pts = [(X(r["step"] * batch), Y(r["val_acc"]), r) for r in rows]
        d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y, _ in pts)
        body += f'<path class="draw" style="--d:{delay}s" pathLength="1" d="{d}" fill="none" stroke="{color}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>'
        for x, y, r in pts:
            body += f'<circle class="dot" style="--d:{delay}s" cx="{x:.1f}" cy="{y:.1f}" r="4.6" fill="{color}"><title>{esc(name)}: step {int(r["step"])}, validation accuracy {pct(r["val_acc"])}</title></circle>'
    # legend + best-checkpoint note
    body += f'<rect x="640" y="38" width="14" height="14" rx="7" fill="{CLAY2}"/><text x="662" y="50" font-size="13" fill="{TEXT}">{esc(series[0][0])}</text>'
    body += f'<rect x="850" y="38" width="14" height="14" rx="7" fill="{CREAM}"/><text x="872" y="50" font-size="13" fill="{TEXT}">{esc(series[1][0])}</text>'
    best = max(f.v2curve, key=lambda r: r["val_acc"])
    bx, by = X(best["step"] * f.v2["effective_batch_pairs"]), Y(best["val_acc"])
    body += (
        f'<g class="lbl" style="--d:2.4s"><line x1="{bx:.1f}" y1="{by - 8:.1f}" x2="{bx:.1f}" y2="{by - 34:.1f}" stroke="{CREAM}"/>'
        f'<text x="{bx:.1f}" y="{by - 42:.1f}" font-size="13" font-weight="700" text-anchor="middle" fill="{CREAM}">selected checkpoint {pct(best["val_acc"])}</text></g>'
    )
    body += f'<text class="m" x="40" y="440" font-size="12" fill="{MUTE}">Points are the validation checks printed in the training log (results/*/val_curve.csv). The test set is scored once, on the selected checkpoint.</text>'
    css = (
        GROW_CSS
        + ".draw{animation:draw 9s ease-out infinite backwards;animation-delay:var(--d)}"
        "@keyframes draw{0%{stroke-dasharray:1;stroke-dashoffset:1;opacity:1}26%{stroke-dasharray:1;stroke-dashoffset:0}90%{stroke-dasharray:1;stroke-dashoffset:0;opacity:1}100%{stroke-dasharray:1;stroke-dashoffset:0;opacity:0}}"
        ".dot{animation:dot 9s ease-out infinite backwards;animation-delay:var(--d)}"
        "@keyframes dot{0%,12%{opacity:0}30%{opacity:1}90%{opacity:1}100%{opacity:0}}"
    )
    return svg(w, h, body, css, "Validation accuracy", "Validation accuracy of the gate run and the main run against training pairs seen.", DEFS_COMMON)


# ---------------------------------------------------------------- the pre-flight ladder
def ladder(f: Facts) -> str:
    w, h = 1300, 470
    st = f.ladder["stages"]
    info = [
        ("env", "Environment", ["GPU present", "fp16 on a T4,", "never bf16"]),
        ("model", "Weights", ["all fp32", "encoder really", "pretrained"]),
        ("data", "Data", ["chosen != rejected", "response marked", "few [UNK]"]),
        ("init", "At init", ["loss near ln 2", "reward sees the", "response"]),
        ("grad", "Gradients", ["finite, non-zero", "weights actually", "change"]),
        ("overfit", "Memorise 4", ["loss printed", "at every step"]),
        ("gate", "Learning gate", ["3,000 real pairs", "must beat a", "coin flip"]),
    ]
    out, bw, gap, x0, y = "", 158, 18, 40, 100
    for i, (key, title, lines) in enumerate(info):
        x = x0 + i * (bw + gap)
        s = st[key]
        total = s["passed"] + s["warned"] + s["failed"]
        ok = s["failed"] == 0
        color = CREAM if ok else CLAY2
        out += (
            f'<g class="stage" style="--d:{i * 0.45}s"><rect x="{x}" y="{y}" width="{bw}" height="168" rx="22" fill="{CARD}" stroke="{color}" stroke-opacity=".75" stroke-width="1.5"/>'
            f'<circle cx="{x + 28}" cy="{y + 32}" r="13" fill="{color}"/><path d="M{x + 22} {y + 32}l4.5 4.5 8-9" fill="none" stroke="{INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<text x="{x + 50}" y="{y + 38}" font-size="16" font-weight="700" fill="{TEXT}">{esc(title)}</text>'
        )
        for j, line in enumerate(lines):
            out += f'<text x="{x + 18}" y="{y + 78 + j * 20}" font-size="13" fill="{MUTE}">{esc(line)}</text>'
        note = f"{s['passed']}/{total} passed" + (f" · {s['warned']} warn" if s["warned"] else "")
        out += f'<text class="m" x="{x + 18}" y="{y + 150}" font-size="12" fill="{color}">{esc(note)}</text></g>'
    # overfit mini chart
    losses = f.ladder["overfit_loss_by_step"]
    cx0, cx1, cy0, cy1 = 70, 560, 340, 430
    pts = [(cx0 + i * (cx1 - cx0) / (len(losses) - 1), cy1 - (v / 0.7) * (cy1 - cy0)) for i, v in enumerate(losses)]
    d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts)
    chart = (
        f'<text x="40" y="318" font-size="15" font-weight="700" fill="{TEXT}">Memorising 4 pairs: the loss at every step</text>'
        f'<line x1="{cx0}" y1="{cy1}" x2="{cx1}" y2="{cy1}" stroke="{LINE}"/>'
        f'<line x1="{cx0}" y1="{cy1 - (math.log(2) / 0.7) * (cy1 - cy0):.1f}" x2="{cx1}" y2="{cy1 - (math.log(2) / 0.7) * (cy1 - cy0):.1f}" stroke="{CREAM}" stroke-dasharray="5 5" stroke-opacity=".8"/>'
        f'<text class="m" x="{cx1}" y="{cy1 - (math.log(2) / 0.7) * (cy1 - cy0) - 6:.1f}" font-size="11" text-anchor="end" fill="{CREAM}">ln 2 = 0.693, knows nothing</text>'
        f'<path class="draw" pathLength="1" d="{d}" fill="none" stroke="{CREAM}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'
        + "".join(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.4" fill="{CREAM}"><title>step {i + 1}: loss {losses[i]:.3f}</title></circle>' for i, (x, y) in enumerate(pts))
        + f'<text class="m" x="{pts[-1][0] - 6:.1f}" y="{pts[-1][1] - 12:.1f}" font-size="12" text-anchor="end" fill="{TEXT}">{losses[-1]:.3f}</text>'
    )
    gate_best = max(f.gate_curve, key=lambda r: r["val_acc"])
    right = (
        f'<text x="640" y="318" font-size="15" font-weight="700" fill="{TEXT}">What the ladder is for</text>'
        f'<text x="640" y="346" font-size="13.5" fill="{MUTE}">The first attempt ran for hours and learned nothing. Each stage targets one way</text>'
        f'<text x="640" y="368" font-size="13.5" fill="{MUTE}">that can happen silently, so a broken run now fails in minutes, before training.</text>'
        f'<text x="640" y="398" font-size="13.5" fill="{TEXT}">Before the main run: {sum(st[k]["passed"] for k in st if k != "gate")} checks passed, {sum(st[k]["warned"] for k in st)} heuristic warning,</text>'
        f'<text x="640" y="420" font-size="13.5" fill="{TEXT}">then the gate reached {pct(gate_best["val_acc"])} validation accuracy on 3,000 pairs.</text>'
    )
    body = (
        bg(w, h)
        + f'<text x="40" y="52" font-size="22" font-weight="700" fill="{TEXT}">The pre-flight ladder: prove it can learn before training it for long</text>'
        + f'<text x="40" y="76" font-size="13.5" fill="{MUTE}">python -m src.training.sanity · any FAIL stops the ladder and the run is not started</text>'
        + out + chart + right
    )
    css = (
        ".stage{animation:pop 7s ease-out infinite backwards;animation-delay:var(--d)}"
        "@keyframes pop{0%{opacity:.25}12%{opacity:1}88%{opacity:1}100%{opacity:.25}}"
        ".draw{animation:draw 7s ease-out infinite}"
        "@keyframes draw{0%{stroke-dasharray:1;stroke-dashoffset:1}40%{stroke-dasharray:1;stroke-dashoffset:0}100%{stroke-dasharray:1;stroke-dashoffset:0}}"
    )
    return svg(w, h, body, css, "Pre-flight ladder", "Seven stages that each catch one way a reward-model run can silently fail, plus the loss while memorising four pairs.", DEFS_COMMON)


# ---------------------------------------------------------------- README blocks
def badge(label: str, value: str, color: str) -> str:
    def enc(s: str) -> str:
        return quote(s.replace("-", "--").replace("_", "__").replace(" ", "_"), safe="_-")

    return f"![{label}: {value}](https://img.shields.io/badge/{enc(label)}-{enc(value)}-{color}?style=flat-square&labelColor=20212B)"


def badges(f: Facts) -> str:
    items = [
        ("console pages", str(f.pages), "2D4354"),
        ("console data", "generated demo", "9E6752"),
        ("reward model accuracy", pct(f.acc), "FED7A5"),
        ("model numbers", "measured", "73766A"),
        ("longer-answer rule", pct(f.base), "534145"),
        ("held-out pairs", f"{f.n_test:,}", "2D4354"),
        ("trained in", f"{f.minutes:.0f} min on a free T4", "9E6752"),
    ]
    return " ".join(badge(*i) for i in items)


def numbers(f: Facts) -> str:
    v, t = f.v2, f.v2["test"]
    ladder_pre = sum(s["passed"] for k, s in f.ladder["stages"].items() if k != "gate")
    ladder_warn = sum(s["warned"] for s in f.ladder["stages"].values())
    g = f.gate
    rows = [
        ("Console", f"{f.pages} pages · one seeded demo dataset (labelled as demo in the UI)"),
        ("Reward model: test accuracy", f"**{pct(f.acc)}** (95% interval ±{f.ci(f.acc) * 100:.1f} points, n = {f.n_test:,})"),
        ("“Longer answer wins” rule, same pairs", f"{pct(f.base)} · the model leads by {(f.acc - f.base) * 100:.1f} points"),
        ("Test loss / calibration error (ECE)", f"{t['loss']:.3f} (coin flip = 0.693) / {t['ece']:.3f}"),
        ("Mean reward margin, chosen minus rejected", f"+{t['margin_mean']:.2f}"),
        ("Validation accuracy at the selected checkpoint", f"{pct(v['val_at_best']['acc'])} (step {v['best_checkpoint_step']} of {v['total_steps']}, {v['val_at_best']['n_pairs']:,} pairs)"),
        ("Training", f"{v['n_train_pairs']:,} pairs · {v['epochs']} epoch · {v['total_steps']} steps · batch {v['effective_batch_pairs']} · {v['gpu']} · {v['precision']} · {f.minutes:.0f} min · peak {v['peak_gpu_mem_gb']} GB"),
        ("Learning gate (3,000 pairs)", f"{pct(g['val_at_best']['acc'])} validation; test {pct(g['test']['acc'])} on a {f.gate_info['n_test_pairs']}-pair sample (noisy)"),
        ("First attempt (v1), test accuracy", f"{pct(f.v1_smoke['test']['acc'])} (3,000 pairs) and {pct(f.v1_main['test']['acc'])} (10,000 pairs), loss 0.6931 = ln 2"),
        ("Pre-flight ladder", f"{ladder_pre} checks passed, {ladder_warn} heuristic warning; then {f.ladder['stages']['gate']['passed']} gate checks passed"),
        ("Python test functions", str(f.tests)),
    ]
    return "| Measure | Value |\n|---|---|\n" + "\n".join(f"| {a} | {b} |" for a, b in rows)


def run_id(f: Facts) -> str:
    return (
        f"<sub>Generated by <code>scripts/build_readme.py</code> from <code>results/</code> and <code>dashboard/src/pages/</code> "
        f"(results/main_10k/summary.json sha256 <code>{f.sha[:12]}…</code>). Edit the text outside the AUTO markers; everything between them is rewritten.</sub>"
    )


# ---------------------------------------------------------------- driver
def render_all(f: Facts, readme_text: str) -> tuple[dict[Path, str], str]:
    files = {
        IMG / "hero.svg": hero(f),
        IMG / "pipeline.svg": pipeline(f),
        IMG / "accuracy.svg": accuracy(f),
        IMG / "curves.svg": curves(f),
        IMG / "ladder.svg": ladder(f),
    }
    blocks = {"BADGES": badges(f), "NUMBERS": numbers(f), "RUN_ID": run_id(f)}
    text = readme_text
    for name, content in blocks.items():
        pattern = re.compile(rf"(<!-- AUTO:{name}:START -->)(.*?)(<!-- AUTO:{name}:END -->)", re.S)
        if not pattern.search(text):
            raise SystemExit(f"README.md is missing the AUTO:{name} markers")
        text = pattern.sub(lambda m, c=content: f"{m.group(1)}\n{c}\n{m.group(3)}", text)
    return files, text


def main() -> None:
    check = "--check" in sys.argv[1:]
    f = load()
    current = README.read_text(encoding="utf-8")
    files, text = render_all(f, current)
    stale = [str(p.relative_to(ROOT)) for p, content in files.items() if not p.exists() or p.read_text(encoding="utf-8") != content]
    if text != current:
        stale.append("README.md")
    if check:
        if stale:
            print("stale: " + ", ".join(stale))
            sys.exit(1)
        print("README is up to date.")
        return
    IMG.mkdir(parents=True, exist_ok=True)
    for path, content in files.items():
        path.write_text(content, encoding="utf-8", newline="\n")
    README.write_text(text, encoding="utf-8", newline="\n")
    print("wrote " + ", ".join(sorted(p.name for p in files)) + " and README.md" if stale else "already up to date")


if __name__ == "__main__":
    main()
