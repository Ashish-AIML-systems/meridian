"""Bradley-Terry pairwise preference loss (custom implementation).

    P(chosen > rejected) = sigmoid(r_c - r_r)
    L = -log sigmoid(r_c - r_r)
"""
from __future__ import annotations

import torch
import torch.nn.functional as F


def bradley_terry_loss(r_chosen: torch.Tensor, r_rejected: torch.Tensor) -> torch.Tensor:
    """Mean of -log sigmoid(r_c - r_r) over the batch.

    Uses logsigmoid (numerically stable for large |margin|) and computes in float32 so
    half-precision rewards don't lose accuracy in the loss.
    """
    margin = r_chosen.float() - r_rejected.float()
    return -F.logsigmoid(margin).mean()


def preference_probability(r_chosen: torch.Tensor, r_rejected: torch.Tensor) -> torch.Tensor:
    """Bradley-Terry P(chosen preferred over rejected) = sigmoid(r_c - r_r)."""
    return torch.sigmoid(r_chosen.float() - r_rejected.float())
