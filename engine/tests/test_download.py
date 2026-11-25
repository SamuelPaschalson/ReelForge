"""Link downloads: format choice, one steady progress bar, stale partial cleanup."""
from reelforge.stages.ingest import DownloadProgress, _drop_stale_partials, download_format


def test_format_prefers_h264_over_https_and_caps_height():
    f = download_format(720)
    first = f.split("/")[0]
    assert "[height<=720]" in first and "[vcodec^=avc1]" in first and "[protocol^=http]" in first
    assert f.endswith("/b")  # always has a last-resort fallback


class Clock:
    t = 0.0

    def __call__(self):
        return self.t


def test_progress_spans_video_and_audio_with_steady_speed():
    out, clock = [], Clock()
    tr = DownloadProgress(total=200 * 2**20, progress=out.append, clock=clock)
    for i in range(1, 11):  # video: 150 MB at 10 MB/s
        clock.t = i * 1.5
        tr.hook({"status": "downloading", "filename": "v", "downloaded_bytes": i * 15 * 2**20, "speed": 50})
    tr.hook({"status": "finished", "filename": "v", "total_bytes": 150 * 2**20})
    clock.t = 20
    tr.hook({"status": "downloading", "filename": "a", "downloaded_bytes": 10 * 2**20})
    assert out[-1].startswith("download progress 80% 160 MB of 200 MB")
    assert "10.0 MB/s" in out[5]  # our window average, not yt-dlp's per-chunk 50 B/s
    assert "less than a minute left" in out[5]


def test_progress_falls_back_to_fragments_and_throttles():
    out, clock = [], Clock()
    tr = DownloadProgress(total=0, progress=out.append, clock=clock)
    tr.hook({"status": "downloading", "filename": "x", "downloaded_bytes": 5, "fragment_index": 10, "fragment_count": 100})
    clock.t = 0.5
    tr.hook({"status": "downloading", "filename": "x", "downloaded_bytes": 6, "fragment_index": 10, "fragment_count": 100})
    assert len(out) == 1 and out[0].startswith("download progress 10%")


def test_stale_partials_of_other_formats_are_removed(tmp_path):
    for n in ("source.f616.mp4.part", "source.f616.mp4.ytdl", "source.f616.mp4.part-Frag3",
              "source.f137.mp4.part", "source.mp4"):
        (tmp_path / n).write_bytes(b"x")
    _drop_stale_partials(tmp_path, {"137", "140"})
    assert sorted(p.name for p in tmp_path.iterdir()) == ["source.f137.mp4.part", "source.mp4"]
