"""Torch-free input construction for (prompt, response) pairs.

Sequence layout:   [CLS] prompt_tokens [SEP] response_tokens [SEP]
Truncation policy (so a long prompt can never push the response out of the window):
  * the response keeps its first `max_response_tokens` tokens,
  * the prompt keeps its *last* tokens (the most recent turns) that still fit in `max_len`.
"""
from __future__ import annotations


def build_pair_ids_ex(prompt_ids: list[int], resp_ids: list[int], *, max_len: int,
                      max_response_tokens: int, cls_id: int, sep_id: int) -> tuple[list[int], bool, int]:
    """Build one input sequence. Returns (input_ids, was_truncated, resp_start).

    `resp_start` is the index of the first response token. The response region is
    `input_ids[resp_start:]` (the response tokens plus the closing [SEP], so it is never empty). Response-aware
    pooling uses it: chosen and rejected share the same prompt, so the signal that separates them lives here.
    """
    budget = max_len - 3  # [CLS] + [SEP] + [SEP]
    if budget < 2:
        raise ValueError("max_len too small")
    max_resp = min(max_response_tokens, budget - 1)  # always leave at least 1 token for the prompt
    resp = resp_ids[:max_resp]
    prompt_budget = budget - len(resp)
    prompt = prompt_ids[-prompt_budget:] if len(prompt_ids) > prompt_budget else prompt_ids
    truncated = len(resp) < len(resp_ids) or len(prompt) < len(prompt_ids)
    resp_start = 2 + len(prompt)  # [CLS] + prompt + [SEP]
    return [cls_id] + prompt + [sep_id] + resp + [sep_id], truncated, resp_start


def build_pair_ids(prompt_ids: list[int], resp_ids: list[int], *, max_len: int,
                   max_response_tokens: int, cls_id: int, sep_id: int) -> tuple[list[int], bool]:
    """Build one input sequence. Returns (input_ids, was_truncated)."""
    ids, truncated, _ = build_pair_ids_ex(prompt_ids, resp_ids, max_len=max_len,
                                          max_response_tokens=max_response_tokens, cls_id=cls_id, sep_id=sep_id)
    return ids, truncated
