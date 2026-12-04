"""Tokenized preference dataset and collator (see tokenization.py for the sequence layout)."""
from __future__ import annotations

import json
from pathlib import Path

import torch
from torch.utils.data import Dataset

from src.data.tokenization import build_pair_ids_ex


def read_jsonl(path: str | Path) -> list[dict]:
    with open(path, "r", encoding="utf-8") as f:
        return [json.loads(line) for line in f]


def _tokenize_texts(tokenizer, texts: list[str], chunk: int = 1024) -> list[list[int]]:
    ids: list[list[int]] = []
    for i in range(0, len(texts), chunk):
        enc = tokenizer(texts[i:i + chunk], add_special_tokens=False)
        ids.extend(enc["input_ids"])
    return ids


class PreferenceDataset(Dataset):
    """Pre-tokenizes prompt/chosen/rejected once. Keeps token lengths for later bias analysis."""

    def __init__(self, rows: list[dict], tokenizer, max_len: int, max_response_tokens: int):
        self.rows = rows
        cls_id, sep_id = tokenizer.cls_token_id, tokenizer.sep_token_id
        prompts = _tokenize_texts(tokenizer, [r["prompt"] for r in rows])
        chosen = _tokenize_texts(tokenizer, [r["chosen"] for r in rows])
        rejected = _tokenize_texts(tokenizer, [r["rejected"] for r in rows])

        self.chosen_ids: list[list[int]] = []
        self.rejected_ids: list[list[int]] = []
        self.chosen_start: list[int] = []     # index of the first response token in each sequence
        self.rejected_start: list[int] = []
        self.chosen_resp_tokens = [len(x) for x in chosen]      # untruncated response lengths
        self.rejected_resp_tokens = [len(x) for x in rejected]
        n_trunc = 0
        for p, c, r in zip(prompts, chosen, rejected):
            ci, tc, cs = build_pair_ids_ex(p, c, max_len=max_len, max_response_tokens=max_response_tokens,
                                           cls_id=cls_id, sep_id=sep_id)
            ri, tr, rs = build_pair_ids_ex(p, r, max_len=max_len, max_response_tokens=max_response_tokens,
                                           cls_id=cls_id, sep_id=sep_id)
            self.chosen_ids.append(ci)
            self.rejected_ids.append(ri)
            self.chosen_start.append(cs)
            self.rejected_start.append(rs)
            n_trunc += int(tc or tr)
        self.truncated_fraction = n_trunc / max(len(rows), 1)

    def __len__(self) -> int:
        return len(self.rows)

    def __getitem__(self, i: int) -> dict:
        return {"chosen_ids": self.chosen_ids[i], "rejected_ids": self.rejected_ids[i],
                "chosen_start": self.chosen_start[i], "rejected_start": self.rejected_start[i], "index": i}


class PairCollator:
    """Pads chosen and rejected sequences to the longest in the batch and stacks them: [chosen; rejected].

    Also returns `resp_mask` (1 on response tokens + the closing [SEP], 0 on [CLS], the prompt and padding),
    used by response-aware pooling.
    """

    def __init__(self, pad_id: int):
        self.pad_id = pad_id

    def __call__(self, batch: list[dict]) -> dict:
        seqs = [b["chosen_ids"] for b in batch] + [b["rejected_ids"] for b in batch]
        starts = [b["chosen_start"] for b in batch] + [b["rejected_start"] for b in batch]
        max_len = max(len(s) for s in seqs)
        input_ids = torch.full((len(seqs), max_len), self.pad_id, dtype=torch.long)
        attention_mask = torch.zeros((len(seqs), max_len), dtype=torch.long)
        resp_mask = torch.zeros((len(seqs), max_len), dtype=torch.long)
        for i, (s, st) in enumerate(zip(seqs, starts)):
            input_ids[i, :len(s)] = torch.tensor(s, dtype=torch.long)
            attention_mask[i, :len(s)] = 1
            resp_mask[i, st:len(s)] = 1
        return {"input_ids": input_ids, "attention_mask": attention_mask, "resp_mask": resp_mask,
                "n_pairs": len(batch), "index": torch.tensor([b["index"] for b in batch])}
