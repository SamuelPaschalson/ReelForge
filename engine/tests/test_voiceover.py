import pytest

from reelforge import voiceover as vo


def test_split_sentences_basic():
    assert vo.split_sentences("He opens it. And then?  Nobody knows!") == ["He opens it.", "And then?", "Nobody knows!"]


def test_split_sentences_long_is_broken_up():
    long = ("word, " * 120).strip()
    parts = vo.split_sentences(long)
    assert len(parts) > 1 and all(len(p) <= 300 for p in parts)


def test_split_sentences_empty():
    assert vo.split_sentences("   ") == []


def test_unknown_voice_rejected(tmp_path):
    with pytest.raises(ValueError):
        vo.synthesize("Hello there.", tmp_path / "x.wav", voice="nope")


def test_empty_script_rejected(tmp_path):
    with pytest.raises(ValueError):
        vo.synthesize("  ", tmp_path / "x.wav")
