"""Torch-free tests for config overrides."""
from src.utils.config import apply_overrides


def _apply(*items):
    return apply_overrides({"run_name": "x", "train": {"lr_encoder": 1.5e-5}, "model": {}}, list(items))


def test_scientific_notation_without_a_dot_is_a_float_not_a_string():
    """Regression: PyYAML parses '1e-5' as a str, which crashed the LR scheduler / AdamW."""
    cfg = _apply("train.lr_encoder=1e-5")
    assert isinstance(cfg["train"]["lr_encoder"], float) and cfg["train"]["lr_encoder"] == 1e-5
    assert _apply("train.lr_encoder=2E-5")["train"]["lr_encoder"] == 2e-5
    assert _apply("train.lr_encoder=1.0e-5")["train"]["lr_encoder"] == 1e-5


def test_other_override_types_are_unchanged():
    cfg = _apply("train.epochs=2", "train.flag=true", "model.pooling=resp_mean", "run_name=gate_3k", "train.precision=fp32",
                 "train.weird=inf", "train.batch=4")
    assert cfg["train"]["epochs"] == 2 and cfg["train"]["flag"] is True
    assert cfg["model"]["pooling"] == "resp_mean" and cfg["run_name"] == "gate_3k"
    assert cfg["train"]["precision"] == "fp32" and cfg["train"]["weird"] == "inf" and cfg["train"]["batch"] == 4


def test_overrides_do_not_mutate_the_input():
    base = {"train": {"lr_encoder": 1.5e-5}}
    apply_overrides(base, ["train.lr_encoder=1e-5"])
    assert base["train"]["lr_encoder"] == 1.5e-5
