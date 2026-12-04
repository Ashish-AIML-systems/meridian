"""NumPy-only metric tests (no torch needed)."""
import math

import numpy as np
import pytest

from src.evaluation.metrics import bt_loss, calibration, length_bias_stats, pairwise_accuracy, summarize


def test_pairwise_accuracy_counts_ties_as_half():
    assert pairwise_accuracy(np.array([1.2, -0.3, 0.0, 2.5])) == pytest.approx((2 + 0.5) / 4)


def test_bt_loss_known_values():
    assert bt_loss(np.zeros(5)) == pytest.approx(math.log(2))
    assert bt_loss(np.array([1000.0])) == pytest.approx(0.0, abs=1e-9)
    assert bt_loss(np.array([-1000.0])) == pytest.approx(1000.0)      # stable, no overflow


def test_calibration_uncertain_model_has_zero_ece():
    assert calibration(np.zeros(100))["ece"] == pytest.approx(0.0, abs=1e-9)


def test_calibration_overconfident_model_has_positive_ece():
    # Always predicts ~99% for "chosen wins" but is right only 60% of the time.
    d = np.where(np.arange(1000) < 600, 4.6, -4.6)
    assert calibration(d)["ece"] > 0.3


def test_length_bias_longer_wins_baseline():
    d = np.array([1.0, -1.0, 1.0, 1.0])
    lc, lr = np.array([10, 4, 9, 3]), np.array([5, 8, 2, 7])
    s = length_bias_stats(d, lc, lr)
    assert s["frac_chosen_longer"] == pytest.approx(0.5)
    assert s["longer_wins_accuracy"] == pytest.approx(0.5)
    assert summarize(d, lc, lr, detailed=True)["length_bias"]["longer_wins_accuracy"] == pytest.approx(0.5)


def test_summarize_keys():
    rng = np.random.default_rng(0)
    out = summarize(rng.normal(1.0, 1.0, 500), detailed=True)
    assert {"acc", "loss", "n_pairs", "margin_mean", "ece"} <= set(out)
    assert 0.5 < out["acc"] < 1.0
