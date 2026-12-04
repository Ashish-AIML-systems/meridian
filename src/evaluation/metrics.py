"""Reward-model evaluation metrics. Pure NumPy so they are cheap to test and reuse.

Everything is computed from `deltas = r_chosen - r_rejected`, one value per held-out comparison.
A reward score is a learned preference signal, not a measure of factual correctness or safety.
"""
from __future__ import annotations

import numpy as np


def pairwise_accuracy(deltas: np.ndarray) -> float:
    """Fraction of pairs where chosen scores higher than rejected (exact ties count as 0.5)."""
    d = np.asarray(deltas, dtype=np.float64)
    return float(((d > 0).sum() + 0.5 * (d == 0).sum()) / max(len(d), 1))


def bt_loss(deltas: np.ndarray) -> float:
    """Mean Bradley-Terry loss  -log sigmoid(delta)  (stable form: log(1 + exp(-delta)))."""
    d = np.asarray(deltas, dtype=np.float64)
    return float(np.logaddexp(0.0, -d).mean())


def margin_stats(deltas: np.ndarray) -> dict:
    d = np.asarray(deltas, dtype=np.float64)
    return {"margin_mean": float(d.mean()), "margin_std": float(d.std()), "margin_median": float(np.median(d)),
            "margin_p10": float(np.percentile(d, 10)), "margin_p90": float(np.percentile(d, 90))}


def calibration(deltas: np.ndarray, n_bins: int = 10) -> dict:
    """Expected calibration error of P(chosen > rejected) = sigmoid(delta).

    Each pair is used in both orientations (p, label 1) and (1-p, label 0), so the metric does not
    depend on which side happened to be called "chosen".
    """
    d = np.asarray(deltas, dtype=np.float64)
    p = 1.0 / (1.0 + np.exp(-d))
    probs = np.concatenate([p, 1.0 - p])
    labels = np.concatenate([np.ones_like(p), np.zeros_like(p)])
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    idx = np.clip(np.digitize(probs, edges[1:-1]), 0, n_bins - 1)
    ece, bins = 0.0, []
    for b in range(n_bins):
        m = idx == b
        if not m.any():
            continue
        conf, acc, frac = float(probs[m].mean()), float(labels[m].mean()), float(m.mean())
        ece += frac * abs(acc - conf)
        bins.append({"bin": b, "confidence": round(conf, 4), "observed": round(acc, 4), "fraction": round(frac, 4)})
    return {"ece": float(ece), "bins": bins}


def _pearson(a: np.ndarray, b: np.ndarray) -> float | None:
    if len(a) < 3 or a.std() == 0 or b.std() == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def length_bias_stats(deltas: np.ndarray, chosen_len: np.ndarray, rejected_len: np.ndarray) -> dict:
    """How much do length and preference move together?

    `longer_wins_accuracy` is a trivial heuristic baseline (always pick the longer response); a reward
    model should beat it clearly before its accuracy is read as more than a length preference.
    """
    d = np.asarray(deltas, dtype=np.float64)
    lc, lr = np.asarray(chosen_len, dtype=np.float64), np.asarray(rejected_len, dtype=np.float64)
    diff = lc - lr
    longer_wins = ((diff > 0).sum() + 0.5 * (diff == 0).sum()) / max(len(diff), 1)
    out = {
        "frac_chosen_longer": float((diff > 0).mean()),
        "longer_wins_accuracy": float(longer_wins),
        "corr_margin_vs_length_diff": _pearson(d, diff),
    }
    for name, mask in (("acc_when_chosen_longer", diff > 0), ("acc_when_chosen_shorter", diff < 0)):
        out[name] = pairwise_accuracy(d[mask]) if mask.any() else None
    return out


def summarize(deltas: np.ndarray, chosen_len: np.ndarray | None = None,
              rejected_len: np.ndarray | None = None, detailed: bool = False) -> dict:
    """Metrics dict. `detailed=True` adds calibration bins and length-bias analysis (use for test)."""
    d = np.asarray(deltas, dtype=np.float64)
    out = {"acc": pairwise_accuracy(d), "loss": bt_loss(d), "n_pairs": int(len(d)), **margin_stats(d)}
    if detailed:
        cal = calibration(d)
        out["ece"], out["calibration_bins"] = cal["ece"], cal["bins"]
        if chosen_len is not None and rejected_len is not None:
            out["length_bias"] = length_bias_stats(d, chosen_len, rejected_len)
    return out
