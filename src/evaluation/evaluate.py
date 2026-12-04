"""Run a reward model over a preference dataset and compute metrics."""
from __future__ import annotations

import numpy as np
import torch
from torch.utils.data import DataLoader

from src.data.dataset import PairCollator, PreferenceDataset
from src.evaluation.metrics import summarize
from src.utils.env import autocast_context


def make_eval_loader(dataset: PreferenceDataset, pad_id: int, batch_size: int, num_workers: int = 0) -> DataLoader:
    return DataLoader(dataset, batch_size=batch_size, shuffle=False, collate_fn=PairCollator(pad_id),
                      num_workers=num_workers, pin_memory=torch.cuda.is_available())


@torch.no_grad()
def collect_rewards(model, loader: DataLoader, device: torch.device, precision: str) -> dict:
    """Return per-pair rewards as NumPy arrays aligned with dataset order."""
    was_training = model.training
    model.eval()
    chosen, rejected, index = [], [], []
    for batch in loader:
        ids = batch["input_ids"].to(device, non_blocking=True)
        mask = batch["attention_mask"].to(device, non_blocking=True)
        resp = batch["resp_mask"].to(device, non_blocking=True)
        with autocast_context(precision, device):
            rc, rr = model.pair_rewards(ids, mask, batch["n_pairs"], resp)
        chosen.append(rc.float().cpu())
        rejected.append(rr.float().cpu())
        index.append(batch["index"])
    model.train(was_training)
    order = torch.cat(index).argsort()
    return {"r_chosen": torch.cat(chosen)[order].numpy(), "r_rejected": torch.cat(rejected)[order].numpy()}


def evaluate(model, dataset: PreferenceDataset, pad_id: int, device: torch.device, precision: str,
             batch_size: int, detailed: bool = False) -> tuple[dict, dict]:
    """Returns (metrics, raw_rewards). `detailed` adds calibration + length-bias analysis."""
    loader = make_eval_loader(dataset, pad_id, batch_size)
    rewards = collect_rewards(model, loader, device, precision)
    deltas = rewards["r_chosen"] - rewards["r_rejected"]
    metrics = summarize(deltas, np.array(dataset.chosen_resp_tokens), np.array(dataset.rejected_resp_tokens),
                        detailed=detailed)
    return metrics, rewards
