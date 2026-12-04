"""Torch-free checks for the inference helpers (full scorer round-trip is exercised in the Colab notebook)."""
import pytest

pytest.importorskip("torch")

from src.inference.predict import format_prompt  # noqa: E402


def test_format_prompt_wraps_plain_text():
    assert format_prompt("  How do I boil an egg? ") == "Human: How do I boil an egg?"


def test_format_prompt_keeps_existing_conversation_format():
    conv = "Human: hi\n\nAssistant: hello\n\nHuman: bye"
    assert format_prompt(conv) == conv
