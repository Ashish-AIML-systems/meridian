"""DeBERTa-v3 reward model: pretrained encoder + custom scalar reward head.

The encoder is fully fine-tuned. The head maps the pooled sequence representation to one scalar.
See `pool_hidden` for the pooling options (response-aware pooling is the default in the configs).
"""
from __future__ import annotations

import torch
import torch.nn as nn
from transformers import AutoConfig, AutoModel


class RewardHead(nn.Module):
    def __init__(self, hidden_size: int, head_hidden: int = 768, dropout: float = 0.1):
        super().__init__()
        self.net = nn.Sequential(
            nn.Dropout(dropout),
            nn.Linear(hidden_size, head_hidden),
            nn.GELU(),
            nn.Dropout(dropout),
            nn.Linear(head_hidden, 1),
        )
        for m in self.net:
            if isinstance(m, nn.Linear):
                nn.init.normal_(m.weight, std=0.02)
                nn.init.zeros_(m.bias)

    def forward(self, pooled: torch.Tensor) -> torch.Tensor:
        return self.net(pooled).squeeze(-1)


POOLINGS = ("mean", "cls", "resp_mean", "cls_resp")
RESP_POOLINGS = ("resp_mean", "cls_resp")   # these need a `resp_mask`


def pooled_dim(pooling: str, hidden_size: int) -> int:
    return 2 * hidden_size if pooling == "cls_resp" else hidden_size


def pool_hidden(hidden: torch.Tensor, attention_mask: torch.Tensor, pooling: str,
                resp_mask: torch.Tensor | None = None) -> torch.Tensor:
    """Turn token states (B, L, H) into one vector per sequence, in fp32.

    mean       mean over all real tokens (prompt + response). In HH-RLHF chosen and rejected share the same
               prompt, so most of this average is identical for both and the preference signal is diluted.
    cls        the [CLS] state only.
    resp_mean  mean over the response tokens only: exactly the part that differs between chosen and rejected.
               Each response state has still attended to the whole prompt, so context is not lost.
    cls_resp   concat(cls, resp_mean): the [CLS] summary plus the response-focused average (default).
    """
    if pooling not in POOLINGS:
        raise ValueError(f"pooling must be one of {POOLINGS}, got {pooling!r}")
    hidden = hidden.float()

    def masked_mean(m: torch.Tensor) -> torch.Tensor:
        m = m.unsqueeze(-1).to(hidden.dtype)
        return (hidden * m).sum(dim=1) / m.sum(dim=1).clamp(min=1.0)

    if pooling == "cls":
        return hidden[:, 0]
    if pooling == "mean":
        return masked_mean(attention_mask)
    if resp_mask is None:
        raise ValueError(f"pooling={pooling!r} needs resp_mask (the collator provides it). Without it the model "
                         f"cannot tell the prompt from the response.")
    resp = masked_mean(resp_mask * attention_mask)
    return resp if pooling == "resp_mean" else torch.cat([hidden[:, 0], resp], dim=-1)


class RewardModel(nn.Module):
    def __init__(self, encoder: nn.Module, hidden_size: int, pooling: str = "mean",
                 head_hidden: int = 768, head_dropout: float = 0.1):
        super().__init__()
        if pooling not in POOLINGS:
            raise ValueError(f"pooling must be one of {POOLINGS}, got {pooling!r}")
        self.encoder = encoder
        self.pooling = pooling
        self.head = RewardHead(pooled_dim(pooling, hidden_size), head_hidden, head_dropout)

    @classmethod
    def from_pretrained_encoder(cls, name: str, pooling: str = "mean", head_hidden: int = 768,
                                head_dropout: float = 0.1, gradient_checkpointing: bool = False) -> "RewardModel":
        # transformers 5.x defaults to dtype="auto", i.e. the checkpoint's own dtype. microsoft/deberta-v3-base is
        # stored in fp16, so without this the encoder trains with fp16 *weights*: AdamW updates smaller than the fp16
        # spacing are rounded away, there is no fp32 master copy, and GradScaler refuses to unscale fp16 parameters.
        # Always train in fp32 and let autocast handle the half-precision compute.
        try:
            encoder, info = AutoModel.from_pretrained(name, output_loading_info=True, dtype=torch.float32)
        except TypeError:  # transformers without `dtype=` and/or `output_loading_info=`
            try:
                encoder, info = AutoModel.from_pretrained(name, output_loading_info=True)
            except TypeError:
                encoder, info = AutoModel.from_pretrained(name), None
        encoder.float()  # no-op if already fp32; exact for fp16/bf16 -> fp32 (every fp16 value is representable)
        if info is not None:
            missing = list(info.get("missing_keys", []))
            n_total = len(encoder.state_dict())
            print(f"[model] pretrained weights loaded for {n_total - len(missing)}/{n_total} encoder tensors "
                  f"(missing={len(missing)}, unexpected={len(info.get('unexpected_keys', []))})")
            if missing:
                print("[model]   first missing keys:", missing[:5])
            if len(missing) > 0.1 * n_total:
                raise RuntimeError("Most encoder weights were NOT loaded from the checkpoint, so training would start "
                                   "from random weights and fail to learn. Check the transformers version / checkpoint format.")
        if gradient_checkpointing:
            encoder.gradient_checkpointing_enable()
        model = cls(encoder, encoder.config.hidden_size, pooling, head_hidden, head_dropout)
        model.assert_fp32_params()
        return model

    @classmethod
    def from_config_only(cls, encoder_config, pooling: str = "mean", head_hidden: int = 32,
                         head_dropout: float = 0.0) -> "RewardModel":
        """Randomly initialised encoder from a config (no download). Used by unit tests."""
        encoder = AutoModel.from_config(encoder_config)
        return cls(encoder, encoder_config.hidden_size, pooling, head_hidden, head_dropout)

    def param_dtypes(self) -> dict[str, int]:
        """Parameter count per dtype, e.g. {'torch.float32': 184400000}."""
        counts: dict[str, int] = {}
        for p in self.parameters():
            counts[str(p.dtype)] = counts.get(str(p.dtype), 0) + p.numel()
        return counts

    def assert_fp32_params(self) -> None:
        """Mixed-precision training needs fp32 master weights; fail loudly instead of training a broken model."""
        dtypes = self.param_dtypes()
        if set(dtypes) != {"torch.float32"}:
            raise RuntimeError(f"Model parameters must all be float32 for mixed-precision training, got {dtypes}. "
                               f"(transformers 5.x loads the checkpoint's own dtype unless dtype=torch.float32.)")

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor,
                resp_mask: torch.Tensor | None = None) -> torch.Tensor:
        hidden = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        pooled = pool_hidden(hidden, attention_mask, self.pooling, resp_mask)  # fp32: half-precision sums can overflow
        # The head runs outside autocast, in fp32: under bf16 autocast the reward itself was rounded to a multiple of
        # 2^-10 (about 1e-3), which swamps the small reward differences a model has to learn early in training.
        with torch.autocast(device_type=pooled.device.type, enabled=False):
            return self.head(pooled)  # shape: (batch,)

    def pair_rewards(self, input_ids: torch.Tensor, attention_mask: torch.Tensor, n_pairs: int,
                     resp_mask: torch.Tensor | None = None) -> tuple[torch.Tensor, torch.Tensor]:
        """Batch layout is [chosen_0..chosen_{n-1}, rejected_0..rejected_{n-1}]; one shared forward pass."""
        rewards = self(input_ids, attention_mask, resp_mask)
        return rewards[:n_pairs], rewards[n_pairs:]

    def trainable_param_groups(self, lr_encoder: float, lr_head: float, weight_decay: float) -> list[dict]:
        """AdamW groups: separate LRs for encoder/head, no weight decay on biases and LayerNorm."""
        no_decay = ("bias", "LayerNorm.weight", "layernorm", "norm.weight")
        groups: dict[tuple[str, bool], list] = {}
        for name, p in self.named_parameters():
            if not p.requires_grad:
                continue
            part = "head" if name.startswith("head.") else "encoder"
            decay = not any(nd in name for nd in no_decay)
            groups.setdefault((part, decay), []).append(p)
        out = []
        for (part, decay), params in groups.items():
            out.append({"params": params, "lr": lr_head if part == "head" else lr_encoder,
                        "weight_decay": weight_decay if decay else 0.0, "name": f"{part}_{'decay' if decay else 'nodecay'}"})
        return out


def load_tokenizer(name: str):
    """DeBERTa-v3 needs `sentencepiece` (and `protobuf`) for its tokenizer."""
    from transformers import AutoTokenizer
    try:
        return AutoTokenizer.from_pretrained(name)
    except Exception as e:  # fast-tokenizer conversion can fail on some versions; fall back to the slow one
        print(f"[model] fast tokenizer failed ({type(e).__name__}: {e}); retrying with use_fast=False")
        try:
            return AutoTokenizer.from_pretrained(name, use_fast=False)
        except Exception as e2:
            raise RuntimeError(
                "Could not load the DeBERTa-v3 tokenizer. The usual cause is a sentencepiece/protobuf version "
                "mismatch (\"incompatible Protobuf Gencode/Runtime versions\"). Fix: pip install "
                "'sentencepiece>=0.2.1,<0.2.3' and rerun (a fresh `!python` process picks it up).") from e2


def encoder_config(name: str):
    return AutoConfig.from_pretrained(name)
