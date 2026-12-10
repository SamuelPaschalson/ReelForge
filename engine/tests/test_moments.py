import wave

import numpy as np

from reelforge.config import Config
from reelforge.stages.moments import excitement, visual_candidates


def _wav(path, seconds, loud_at):
    sr = 16000
    rng = np.random.default_rng(3)
    x = rng.normal(0, 300, sr * seconds)
    for a, b in loud_at:
        x[a * sr:b * sr] = rng.normal(0, 6000, (b - a) * sr)   # crowd roar
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(np.clip(x, -32000, 32000).astype(np.int16).tobytes())


def test_the_excitement_peak_is_where_the_sound_surges_and_shots_cut_fast():
    loud = np.full(120, 50.0); loud[70:75] = 80.0
    score, parts = excitement(loud, [70 + k * 0.7 for k in range(8)])
    assert 68 <= int(np.argmax(score)) <= 76
    assert parts["surge"][72] > 1 and parts["cuts"][72] > 1


def test_clips_build_up_to_the_peak_and_do_not_overlap(tmp_path):
    p = tmp_path / "audio.wav"
    _wav(p, 200, [(60, 64), (150, 154)])
    cfg = Config()
    v = visual_candidates(p, 200.0, [], [], [], 3, cfg, 1)
    assert len(v) == 2
    for c, peak in zip(v, (62, 152)):
        assert c.start < peak < c.end and peak - c.start > c.end - peak   # more build-up than tail
        assert c.visual and c.selected and not c.filler
    assert v[0].end <= v[1].start
