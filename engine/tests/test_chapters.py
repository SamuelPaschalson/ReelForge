from reelforge import chapters as C


def test_labels_split_sides_stay_in_frame_and_do_not_overlap():
    labels = [{"part": p, "label": f"Label {p}", "sub": "a short detail line"} for p in "abcd"]
    pts = [(0.5, 0.2), (0.52, 0.25), (0.55, 0.3), (0.5, 0.33)]   # all in the middle, close together
    items = C.layout_labels(labels, pts, 1080, 1920)
    assert {it["left"] for it in items} == {True, False}
    for side in (True, False):
        ys = sorted(it["ly"] for it in items if it["left"] == side)
        assert all(b - a >= 100 for a, b in zip(ys, ys[1:]))
    for it in items:
        assert 0 <= it["near"] <= 1080 and 0 <= it["ly"] and it["ry"] < 1920 * 0.75


def test_script_cleanup_needs_real_chapters():
    data = {"title": "T", "footer": "x", "chapters": [
        {"name": "A", "object": "a watch", "labels": [{"part": "p", "label": "L", "sub": "s"}], "narration": ["One.", "Two."]},
        {"name": "B", "object": "a valve", "labels": [{"part": "p", "label": "L", "sub": "s"}], "narration": ["One."]},
        {"name": "C", "object": "", "labels": [], "narration": []}]}
    s = C.clean_script(data)
    assert len(s["chapters"]) == 2 and s["footer"] == "X"
