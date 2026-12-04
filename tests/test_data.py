"""Torch-free tests: parsing, filtering, prompt-level splitting, input construction."""
from src.data.preprocess import (group_key, normalize_prompt, parse_rows, split_final_response, split_pool)
from src.data.tokenization import build_pair_ids

CLS, SEP = 1, 2


def _row(i, chosen, rejected, split="train"):
    return {"subset": "helpful-base", "split": split, "idx": i, "chosen": chosen, "rejected": rejected}


def _conv(prompt, answer):
    return f"\n\nHuman: {prompt}\n\nAssistant: {answer}"


def _stats():
    from collections import defaultdict
    return defaultdict(int)


def test_split_final_response_uses_last_assistant_turn():
    text = "\n\nHuman: hi\n\nAssistant: hello\n\nHuman: how are you?\n\nAssistant: fine, thanks"
    prompt, resp = split_final_response(text)
    assert resp == "fine, thanks"
    assert prompt.endswith("how are you?") and "hello" in prompt


def test_split_final_response_unparseable():
    assert split_final_response("\n\nHuman: no assistant turn") is None


def test_parse_rows_keeps_labels_and_counts_drops():
    rows = [
        _row(0, _conv("q1", "good"), _conv("q1", "bad")),                  # kept
        _row(1, _conv("q2", "same"), _conv("q2", "same")),                 # identical responses
        _row(2, _conv("q3", "a"), _conv("DIFFERENT", "b")),                # prompt mismatch
        _row(3, "\n\nHuman: x", _conv("q4", "b")),                         # unparseable
        _row(4, _conv("q5", ""), _conv("q5", "b")),                        # empty response
    ]
    stats = _stats()
    out = parse_rows(rows, stats)
    assert len(out) == 1
    assert out[0]["chosen"] == "good" and out[0]["rejected"] == "bad"   # label direction preserved
    assert stats["raw"] == 5 and stats["kept"] == 1
    assert stats["dropped_identical_responses"] == 1
    assert stats["dropped_prompt_mismatch"] == 1
    assert stats["dropped_unparseable"] == 1
    assert stats["dropped_empty"] == 1


def test_group_key_normalizes_whitespace_and_case():
    assert group_key("Human:  Hello   World") == group_key("human: hello world")
    assert normalize_prompt(" A  b ") == "a b"


def _pool(n_prompts, per_prompt=1):
    return [{"id": f"{p}-{k}", "group": f"g{p}", "prompt": f"p{p}", "chosen": "c", "rejected": "r"}
            for p in range(n_prompts) for k in range(per_prompt)]


def test_split_pool_is_group_disjoint_and_exact_size():
    pool = _pool(200, per_prompt=2)
    train, val, _ = split_pool(pool, val_pairs=30, train_pairs=100, seed=1)
    assert len(train) == 100 and len(val) == 30
    assert not ({r["group"] for r in train} & {r["group"] for r in val})


def test_split_pool_train_sets_are_nested_and_val_fixed():
    pool = _pool(500)
    tr_small, val_a, _ = split_pool(pool, 50, 100, seed=7)
    tr_big, val_b, _ = split_pool(pool, 50, 300, seed=7)
    assert [r["id"] for r in val_a] == [r["id"] for r in val_b]
    assert [r["id"] for r in tr_small] == [r["id"] for r in tr_big[:100]]


def test_split_pool_raises_when_pool_too_small():
    try:
        split_pool(_pool(10), 5, 20, seed=0)
    except ValueError as e:
        assert "usable pairs" in str(e)
    else:
        raise AssertionError("expected ValueError")


def test_build_pair_ids_layout_and_no_truncation():
    ids, trunc = build_pair_ids([10, 11], [20, 21, 22], max_len=32, max_response_tokens=16, cls_id=CLS, sep_id=SEP)
    assert ids == [CLS, 10, 11, SEP, 20, 21, 22, SEP]
    assert trunc is False


def test_build_pair_ids_truncates_prompt_from_left_and_response_from_right():
    prompt = list(range(100, 200))          # long prompt
    resp = list(range(300, 400))            # long response
    ids, trunc = build_pair_ids(prompt, resp, max_len=40, max_response_tokens=10, cls_id=CLS, sep_id=SEP)
    assert trunc and len(ids) <= 40
    assert ids[0] == CLS and ids[-1] == SEP
    sep_pos = ids.index(SEP)
    kept_prompt, kept_resp = ids[1:sep_pos], ids[sep_pos + 1:-1]
    assert kept_resp == resp[:10]                       # response keeps its beginning
    assert kept_prompt == prompt[-len(kept_prompt):]    # prompt keeps its most recent tokens
    assert len(ids) == 40                               # budget fully used


def test_build_pair_ids_ex_resp_start_marks_first_response_token():
    from src.data.tokenization import build_pair_ids_ex
    ids, trunc, start = build_pair_ids_ex([10, 11], [20, 21, 22], max_len=32, max_response_tokens=16,
                                          cls_id=CLS, sep_id=SEP)
    assert ids == [CLS, 10, 11, SEP, 20, 21, 22, SEP]
    assert start == 4 and ids[start] == 20
    assert ids[start:] == [20, 21, 22, SEP]             # response region = response + closing SEP (never empty)


def test_build_pair_ids_ex_resp_start_after_prompt_truncation():
    from src.data.tokenization import build_pair_ids_ex
    prompt, resp = list(range(100, 200)), list(range(300, 400))
    ids, trunc, start = build_pair_ids_ex(prompt, resp, max_len=40, max_response_tokens=10, cls_id=CLS, sep_id=SEP)
    assert trunc and ids[start:] == resp[:10] + [SEP]
    assert ids[start - 1] == SEP                        # the separator sits right before the response


def test_build_pair_ids_ex_matches_build_pair_ids():
    from src.data.tokenization import build_pair_ids_ex
    kw = dict(max_len=24, max_response_tokens=8, cls_id=CLS, sep_id=SEP)
    for p, r in (([5, 6], [7]), (list(range(50)), list(range(60, 90))), ([1], list(range(40)))):
        a = build_pair_ids(p, r, **kw)
        b = build_pair_ids_ex(p, r, **kw)
        assert a == (b[0], b[1])


def test_build_pair_ids_long_response_never_squeezes_prompt_to_zero():
    ids, _ = build_pair_ids([5, 6, 7], list(range(50)), max_len=16, max_response_tokens=999, cls_id=CLS, sep_id=SEP)
    assert len(ids) <= 16
    assert ids[1:ids.index(SEP)] != []                  # at least one prompt token survives
