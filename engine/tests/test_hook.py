from reelforge.schemas import Word
from reelforge.stages.hook import candidate_lines
from reelforge.stages.smartcut import remap_all


def _words(spec):
    out, t = [], 0.0
    for text in spec.split():
        out.append(Word(start=t, end=t + 0.3, text=text))
        t += 0.35
    return out


def test_candidate_lines_start_at_sentences_and_skip_the_opening():
    ws = _words("So we talked. " * 3 + "This changes everything for every family here! And then we left early today.")
    lines = candidate_lines(ws, 0.0, ws[-1].end)
    assert lines, "expected at least one line"
    for ln in lines:
        assert ln["start"] >= 3.0                   # not from the clip's own opening
        assert ln["text"][0].isupper()              # begins at a sentence start
        assert 1.2 <= ln["end"] - ln["start"] <= 5.0
    assert any(ln["text"].startswith("This changes everything") for ln in lines)


def test_remap_all_finds_every_copy_of_a_cold_open_moment():
    segs = [(10.0, 12.0, 1.0), (0.0, 12.0, 1.0)]    # hook 10-12, then the whole clip
    assert remap_all(11.0, segs) == [1.0, 13.0]
    assert remap_all(5.0, segs) == [7.0]
