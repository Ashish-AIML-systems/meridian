"""Response-aware pooling and the collator's resp_mask. Needs torch (runs on Colab)."""
import pytest

torch = pytest.importorskip("torch")

from src.data.dataset import PairCollator  # noqa: E402
from src.models.reward_model import POOLINGS, pool_hidden, pooled_dim  # noqa: E402


def _hidden():
    """B=2, L=5, H=3. Every feature of token t in sequence b equals 10*b + t, so means are easy to compute by hand."""
    t = torch.arange(5).float().view(1, 5, 1)
    b = torch.arange(2).float().view(2, 1, 1) * 10
    return (b + t).expand(2, 5, 3).clone()


ATTN = torch.tensor([[1, 1, 1, 1, 1], [1, 1, 1, 1, 0]])      # second sequence has one padding position
RESP = torch.tensor([[0, 0, 0, 1, 1], [0, 0, 1, 1, 0]])      # response tokens only (prompt / CLS / padding are 0)


def test_cls_pooling_is_the_first_token():
    out = pool_hidden(_hidden(), ATTN, "cls")
    assert out.shape == (2, 3) and torch.allclose(out[:, 0], torch.tensor([0.0, 10.0]))


def test_mean_pooling_uses_all_real_tokens_but_not_padding():
    out = pool_hidden(_hidden(), ATTN, "mean")
    assert torch.allclose(out[:, 0], torch.tensor([2.0, 11.5]))     # mean(0..4) and mean(10..13)


def test_resp_mean_ignores_prompt_and_padding():
    out = pool_hidden(_hidden(), ATTN, "resp_mean", RESP)
    assert torch.allclose(out[:, 0], torch.tensor([3.5, 12.5]))     # tokens 3,4 and tokens 12,13 -> 10+2.5


def test_cls_resp_concatenates_cls_and_response_mean():
    out = pool_hidden(_hidden(), ATTN, "cls_resp", RESP)
    assert out.shape == (2, 6)
    assert torch.allclose(out[:, 0], torch.tensor([0.0, 10.0]))     # cls half
    assert torch.allclose(out[:, 3], torch.tensor([3.5, 12.5]))     # response-mean half


def test_response_pooling_requires_resp_mask():
    for pooling in ("resp_mean", "cls_resp"):
        with pytest.raises(ValueError, match="resp_mask"):
            pool_hidden(_hidden(), ATTN, pooling)


def test_unknown_pooling_is_rejected():
    with pytest.raises(ValueError, match="pooling"):
        pool_hidden(_hidden(), ATTN, "max")


def test_pooled_dim():
    assert pooled_dim("cls_resp", 768) == 1536
    assert all(pooled_dim(p, 768) == 768 for p in POOLINGS if p != "cls_resp")


def test_pooling_returns_fp32_even_for_half_input():
    out = pool_hidden(_hidden().half(), ATTN, "cls_resp", RESP)
    assert out.dtype == torch.float32


def test_collator_builds_resp_mask_and_padding():
    batch = [{"chosen_ids": [1, 10, 2, 20, 21, 2], "rejected_ids": [1, 10, 2, 30, 2],
              "chosen_start": 3, "rejected_start": 3, "index": 0}]
    out = PairCollator(0)(batch)
    assert out["input_ids"].tolist() == [[1, 10, 2, 20, 21, 2], [1, 10, 2, 30, 2, 0]]
    assert out["attention_mask"].tolist() == [[1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 0]]
    assert out["resp_mask"].tolist() == [[0, 0, 0, 1, 1, 1], [0, 0, 0, 1, 1, 0]]   # response + closing SEP only
    assert out["n_pairs"] == 1


def _tiny_cfg():
    from transformers import DebertaV2Config
    return DebertaV2Config(vocab_size=100, hidden_size=32, num_hidden_layers=2, num_attention_heads=2,
                           intermediate_size=64, max_position_embeddings=64, type_vocab_size=0,
                           relative_attention=True, position_buckets=8, max_relative_positions=16,
                           pos_att_type=["p2c", "c2p"], position_biased_input=False,
                           pad_token_id=0, hidden_dropout_prob=0.0, attention_probs_dropout_prob=0.0)


@pytest.mark.parametrize("pooling", POOLINGS)
def test_tiny_model_forward_backward_with_every_pooling(pooling):
    from src.models.reward_model import RewardModel
    from src.training.loss import bradley_terry_loss

    model = RewardModel.from_config_only(_tiny_cfg(), pooling=pooling, head_hidden=16)
    ids = torch.randint(3, 100, (4, 12))
    mask = torch.ones_like(ids)
    resp = torch.zeros_like(ids)
    resp[:, 6:] = 1
    r = model(ids, mask, resp)
    assert r.shape == (4,) and torch.isfinite(r).all() and r.dtype == torch.float32
    rc, rr = model.pair_rewards(ids, mask, 2, resp)
    bradley_terry_loss(rc, rr).backward()
    first_linear = model.head.net[1]
    assert first_linear.in_features == pooled_dim(pooling, 32)
    assert first_linear.weight.grad is not None and float(first_linear.weight.grad.abs().sum()) > 0


def test_model_with_response_pooling_raises_without_mask():
    from src.models.reward_model import RewardModel

    model = RewardModel.from_config_only(_tiny_cfg(), pooling="cls_resp", head_hidden=16)
    ids = torch.randint(3, 100, (2, 8))
    with pytest.raises(ValueError, match="resp_mask"):
        model(ids, torch.ones_like(ids))
