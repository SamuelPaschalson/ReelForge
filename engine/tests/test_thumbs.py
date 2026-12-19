import numpy as np

from reelforge import thumbs


def test_caption_times_are_skipped(tmp_path):
    ass = tmp_path / "c.ass"
    ass.write_text("[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,HI\n"
                   "Dialogue: 0,0:00:05.50,0:00:06.00,Default,,0,0,0,,YO\n", encoding="utf-8")
    spans = thumbs.busy_spans(ass)
    assert spans == [(1.0, 3.0), (5.5, 6.0)]
    times = thumbs.free_times(8.0, spans, n=40)
    assert times and not any(0.88 <= t <= 3.12 or 5.38 <= t <= 6.12 for t in times)


def test_three_best_frames_spread_out():
    c = [thumbs.Pick(t=t, score=s, face_cy=None, clip_t=t) for t, s in [(1, 9), (1.5, 8.9), (6, 5), (12, 4), (13, 7)]]
    got = thumbs.choose(c)
    assert [p.t for p in got] == [1, 13, 6]


def test_burned_in_caption_band_is_found():
    import cv2
    img = np.full((720, 1280, 3), 90, np.uint8)
    cv2.putText(img, "BURNED IN CAPTION TEXT", (180, 560), cv2.FONT_HERSHEY_DUPLEX, 2.6, (255, 255, 255), 9)
    cv2.putText(img, "BURNED IN CAPTION TEXT", (180, 560), cv2.FONT_HERSHEY_DUPLEX, 2.6, (0, 220, 255), 4)
    band = thumbs.cover_band(cv2, img)
    assert band and band[0] < 560 / 720 < band[1] + 0.05
    assert thumbs.cover_band(cv2, np.full((720, 1280, 3), 90, np.uint8)) is None


def test_polish_fades_the_bottom_dark_and_keeps_the_top():
    img = np.full((400, 300, 3), 180, np.uint8)
    out = thumbs.polish(img, from_top=False)
    assert out.shape == img.shape
    assert out[-2, 150].mean() < 40 and out[60, 150].mean() > 140
