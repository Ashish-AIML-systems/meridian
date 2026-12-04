"""Score responses with a trained PreferenceLab reward model.

    from src.inference.predict import RewardScorer
    scorer = RewardScorer("experiments/results/smoke_3k")
    scorer.score("How do I boil an egg?", ["Put it in boiling water for 8 minutes.", "No."])
    scorer.compare("How do I boil an egg?", "Put it in boiling water for 8 minutes.", "No.")
    scorer.rank("How do I boil an egg?", candidates)       # Best-of-N style reranking

A reward is a learned preference signal, not a measure of factual correctness or safety.
"""
from __future__ import annotations

import json
from pathlib import Path

import torch
from transformers import AutoConfig, AutoModel, AutoTokenizer

from src.data.tokenization import build_pair_ids_ex
from src.models.reward_model import RewardModel
from src.utils.env import autocast_context, get_device, resolve_precision


def format_prompt(prompt: str) -> str:
    """Training prompts look like 'Human: ...\\n\\nAssistant: ...\\n\\nHuman: ...'. Wrap plain text the same way."""
    p = prompt.strip()
    return p if p.startswith("Human:") else f"Human: {p}"


class RewardScorer:
    def __init__(self, run_dir: str | Path, checkpoint: str = "best.pt", device: str | None = None,
                 precision: str = "auto"):
        run_dir = Path(run_dir)
        cfg = json.loads((run_dir / "reward_config.json").read_text(encoding="utf-8"))
        self.max_len, self.max_resp = cfg["max_len"], cfg["max_response_tokens"]
        self.device = torch.device(device) if device else get_device()
        self.precision = resolve_precision(precision, self.device)

        self.tokenizer = AutoTokenizer.from_pretrained(run_dir / "tokenizer")
        encoder = AutoModel.from_config(AutoConfig.from_pretrained(run_dir / "encoder_config"))
        self.model = RewardModel(encoder, encoder.config.hidden_size, cfg["pooling"],
                                 cfg["head_hidden"], cfg["head_dropout"])
        state = torch.load(run_dir / checkpoint, map_location="cpu", weights_only=False)
        self.model.load_state_dict(state["model"])
        self.model.to(self.device).eval()

    @torch.no_grad()
    def score(self, prompt: str, responses: list[str], batch_size: int = 8) -> list[float]:
        tok = self.tokenizer
        p_ids = tok(format_prompt(prompt), add_special_tokens=False)["input_ids"]
        built = [build_pair_ids_ex(p_ids, tok(r.strip(), add_special_tokens=False)["input_ids"], max_len=self.max_len,
                                   max_response_tokens=self.max_resp, cls_id=tok.cls_token_id,
                                   sep_id=tok.sep_token_id) for r in responses]
        seqs = [b[0] for b in built]
        starts = [b[2] for b in built]
        out: list[float] = []
        for i in range(0, len(seqs), batch_size):
            chunk, chunk_starts = seqs[i:i + batch_size], starts[i:i + batch_size]
            width = max(len(s) for s in chunk)
            ids = torch.full((len(chunk), width), tok.pad_token_id, dtype=torch.long)
            mask = torch.zeros((len(chunk), width), dtype=torch.long)
            resp_mask = torch.zeros((len(chunk), width), dtype=torch.long)
            for j, (s, st) in enumerate(zip(chunk, chunk_starts)):
                ids[j, :len(s)] = torch.tensor(s)
                mask[j, :len(s)] = 1
                resp_mask[j, st:len(s)] = 1
            with autocast_context(self.precision, self.device):
                r = self.model(ids.to(self.device), mask.to(self.device), resp_mask.to(self.device))
            out.extend(r.float().cpu().tolist())
        return out

    def compare(self, prompt: str, response_a: str, response_b: str) -> dict:
        ra, rb = self.score(prompt, [response_a, response_b])
        p_a = float(torch.sigmoid(torch.tensor(ra - rb)))
        return {"reward_a": ra, "reward_b": rb, "p_a_preferred": p_a, "winner": "A" if ra >= rb else "B"}

    def rank(self, prompt: str, candidates: list[str]) -> list[tuple[str, float]]:
        scores = self.score(prompt, candidates)
        return sorted(zip(candidates, scores), key=lambda t: t[1], reverse=True)
