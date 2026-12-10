from reelforge.styleclone import aspect_of, to_settings

SEEN = {"caption_style": "karaoke", "caption_position": "lower", "words_per_caption": 2, "title_card": True,
        "progress_bar": False, "punch_in_zooms": False, "layout": "full", "summary": "Lower karaoke captions."}


def test_aspect_from_the_video_size():
    assert aspect_of(1080, 1920) == "9:16" and aspect_of(1080, 1350) == "4:5"
    assert aspect_of(1080, 1080) == "1:1" and aspect_of(1920, 1080) == "16:9"


def test_pace_sets_the_edit_intensity_and_captions_follow_what_was_seen():
    calm = to_settings(SEEN, 4, 1080, 1920)
    assert calm["intensity"] == 1 and calm["captionStyle"] == "karaoke" and calm["captionY"] == 0.7
    assert calm["captionAnimation"] == "pop" and calm["hookTitle"] and not calm["progressBar"]
    assert to_settings(SEEN, 12, 1080, 1920)["intensity"] == 2
    assert to_settings({**SEEN, "punch_in_zooms": True}, 14, 1080, 1920)["intensity"] == 3
    none = to_settings({**SEEN, "caption_style": "none", "layout": "split"}, 30, 1920, 1080)
    assert none["burnCaptions"] is False and none["reframe"] == "split" and none["aspect"] == "16:9"
