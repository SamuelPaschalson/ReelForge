from reelforge.schemas import Word
from reelforge.stages.pace import word_cuts


def W(t, a, b):
    return Word(text=t, start=a, end=b)


def test_fillers_and_stutters_are_cut_but_emphasis_is_kept():
    ws = [W("So", 0.0, 0.2), W("um,", 0.3, 0.6), W("well", 0.62, 0.68), W("I", 0.7, 0.8), W("I", 0.85, 0.95), W("think", 1.0, 1.3),
          W("it", 1.4, 1.5), W("was", 1.5, 1.7), W("it", 1.8, 1.9), W("was", 1.9, 2.1), W("good.", 2.2, 2.5),
          W("Go", 3.0, 3.2), W("go", 3.25, 3.45), W("go!", 3.5, 3.8)]
    cuts = word_cuts(ws)
    whys = [c[2] for c in cuts]
    assert whys == ["filler", "stutter", "stutter"]
    assert abs(cuts[0][0] - 0.3) < 1e-6 and cuts[0][1] <= 0.62          # "um," up to the next word
    assert abs(cuts[1][0] - 0.7) < 1e-6 and cuts[1][1] < 0.85          # first "I" only
    assert abs(cuts[2][0] - 1.4) < 1e-6 and cuts[2][1] < 1.8           # first "it was" only
    assert all(c[1] <= 3.0 for c in cuts)                               # "go go go" untouched

