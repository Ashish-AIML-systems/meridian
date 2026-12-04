"""Bradley-Terry loss, metrics, and a tiny end-to-end model step. Needs torch (runs on Colab)."""
import math

import numpy as np
import pytest

torch = pytest.importorskip("torch")

from src.evaluation.metrics import bt_loss, pairwise_accuracy  # noqa: E402
from src.training.loss import bradley_terry_loss, preference_probability  # noqa: E402


def test_loss_matches_formula():
    rc, rr = torch.tensor([2.0, 0.5, -1.0]), torch.tensor([1.0, 1.5, -3.0])
    expected = np.mean([-math.log(1 / (1 + math.exp(-(a - b)))) for a, b in zip(rc.tolist(), rr.tolist())])
    assert bradley_terry_loss(rc, rr).item() == pytest.approx(expected, rel=1e-6)


def test_loss_equal_rewards_is_log2():
    z = torch.zeros(4)
    assert bradley_terry_loss(z, z).item() == pytest.approx(math.log(2), rel=1e-6)


def test_loss_is_stable_for_huge_margins():
    big = bradley_terry_loss(torch.tensor([1000.0]), torch.tensor([-1000.0]))
    wrong = bradley_terry_loss(torch.tensor([-1000.0]), torch.tensor([1000.0]))
    assert torch.isfinite(big) and big.item() == pytest.approx(0.0, abs=1e-6)
    assert torch.isfinite(wrong) and wrong.item() == pytest.approx(2000.0, rel=1e-4)


def test_loss_gradient_pushes_chosen_up_rejected_down():
    rc = torch.tensor([0.0], requires_grad=True)
    rr = torch.tensor([0.0], requires_grad=True)
    bradley_terry_loss(rc, rr).backward()
    assert rc.grad.item() < 0 < rr.grad.item()      # descending the loss raises rc and lowers rr
    assert rc.grad.item() == pytest.approx(-0.5)


def test_loss_works_on_half_precision_inputs():
    rc, rr = torch.tensor([1.0]).half(), torch.tensor([0.0]).half()
    assert bradley_terry_loss(rc, rr).dtype == torch.float32
    assert preference_probability(rc, rr).item() == pytest.approx(1 / (1 + math.exp(-1)), rel=1e-3)


def test_numpy_metrics_agree_with_torch_loss():
    d = np.array([1.2, -0.3, 0.0, 2.5])
    assert bt_loss(d) == pytest.approx(bradley_terry_loss(torch.tensor(d), torch.zeros(4)).item(), rel=1e-5)
    assert pairwise_accuracy(d) == pytest.approx((2 + 0.5) / 4)    # tie counts as half


def _tiny_cfg():
    from transformers import DebertaV2Config
    return DebertaV2Config(vocab_size=100, hidden_size=32, num_hidden_layers=2, num_attention_heads=2,
                           intermediate_size=64, max_position_embeddings=64, type_vocab_size=0,
                           relative_attention=True, position_buckets=8, max_relative_positions=16,
                           pos_att_type=["p2c", "c2p"], position_biased_input=False,
                           pad_token_id=0, hidden_dropout_prob=0.0, attention_probs_dropout_prob=0.0)


def test_fp16_encoder_is_rejected_and_head_output_stays_fp32():
    """Regression: transformers 5.x loaded deberta-v3-base as fp16 weights, which silently broke training."""
    from src.models.reward_model import RewardModel

    model = RewardModel.from_config_only(_tiny_cfg(), pooling="mean", head_hidden=16)
    model.assert_fp32_params()                                   # a fresh model is fp32
    model.encoder.half()                                         # what dtype="auto" did to the real checkpoint
    with pytest.raises(RuntimeError, match="float32"):
        model.assert_fp32_params()
    model.encoder.float()
    model.assert_fp32_params()

    ids = torch.randint(3, 100, (2, 8))
    with torch.autocast("cpu", dtype=torch.bfloat16):            # half-precision compute for the encoder ...
        r = model(ids, torch.ones_like(ids))
    assert r.dtype == torch.float32                              # ... but the reward itself is not rounded to bf16


def test_tiny_reward_model_forward_backward_and_param_groups():
    """Random tiny DeBERTa-v2 (no download): shapes, mask-invariance of mean pooling, one optimizer step."""
    from transformers import DebertaV2Config
    from src.models.reward_model import RewardModel

    cfg = DebertaV2Config(vocab_size=100, hidden_size=32, num_hidden_layers=2, num_attention_heads=2,
                          intermediate_size=64, max_position_embeddings=64, type_vocab_size=0,
                          relative_attention=True, position_buckets=8, max_relative_positions=16,
                          pos_att_type=["p2c", "c2p"], position_biased_input=False,
                          pad_token_id=0, hidden_dropout_prob=0.0, attention_probs_dropout_prob=0.0)
    model = RewardModel.from_config_only(cfg, pooling="mean", head_hidden=16)
    model.eval()
    ids = torch.randint(3, 100, (4, 12))
    mask = torch.ones_like(ids)
    r = model(ids, mask)
    assert r.shape == (4,)

    # padding must not change a sequence's reward (mean pooling is mask-aware)
    padded = torch.cat([ids[:1], torch.zeros(1, 5, dtype=torch.long)], dim=1)
    pmask = torch.cat([mask[:1], torch.zeros(1, 5, dtype=torch.long)], dim=1)
    assert model(padded, pmask).item() == pytest.approx(r[0].item(), abs=1e-4)

    groups = model.trainable_param_groups(2e-5, 1e-4, 0.01)
    assert {g["name"] for g in groups} >= {"head_decay", "encoder_decay"}
    assert all(g["lr"] == (1e-4 if g["name"].startswith("head") else 2e-5) for g in groups)
    assert sum(len(g["params"]) for g in groups) == len(list(model.parameters()))

    model.train()
    opt = torch.optim.AdamW(groups)
    rc, rr = model.pair_rewards(ids, mask, 2)
    before = bradley_terry_loss(rc, rr).item()
    bradley_terry_loss(rc, rr).backward()
    assert all(p.grad is not None for p in model.head.parameters())
    opt.step()
    assert np.isfinite(before)
