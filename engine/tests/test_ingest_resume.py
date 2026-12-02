"""A resumed link download must never treat a single stream as the finished file."""
from reelforge.stages.ingest import _find_downloaded


def test_stream_pieces_are_not_a_finished_download(tmp_path):
    (tmp_path / "source.f136.mp4").write_bytes(b"video only")
    (tmp_path / "source.f140.m4a.part").write_bytes(b"half the audio")
    assert _find_downloaded(tmp_path) is None


def test_joined_file_is_found(tmp_path):
    (tmp_path / "source.f136.mp4").write_bytes(b"video only")
    (tmp_path / "source.mp4").write_bytes(b"joined")
    assert _find_downloaded(tmp_path).name == "source.mp4"
