"""Text utilities: sentence segmentation from word timings, and SRT output."""

from __future__ import annotations

from pathlib import Path

from .schemas import Sentence, Word

# A word ending a sentence (keep it simple and language-agnostic enough for v1).
_SENTENCE_ENDINGS = (".", "?", "!", "…")
# Hard cap so a monologue with no punctuation still breaks into usable cues.
_MAX_SENTENCE_S = 12.0


def segment_sentences(words: list[Word]) -> list[Sentence]:
    """Group words into sentences on terminal punctuation, with a duration cap.

    Boundaries matter downstream: clip selection snaps clip edges to these, so a
    clip never starts or ends mid-sentence (SPEC Section 5).
    """
    sentences: list[Sentence] = []
    buf: list[Word] = []

    def flush() -> None:
        if not buf:
            return
        text = " ".join(w.text.strip() for w in buf).strip()
        text = " ".join(text.split())  # collapse whitespace
        if text:
            sentences.append(Sentence(start=buf[0].start, end=buf[-1].end, text=text))

    for word in words:
        buf.append(word)
        token = word.text.strip()
        ends_sentence = token.endswith(_SENTENCE_ENDINGS)
        too_long = (word.end - buf[0].start) >= _MAX_SENTENCE_S
        if ends_sentence or too_long:
            flush()
            buf = []
    flush()
    return sentences


def _fmt_ts(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(sentences: list[Sentence], path: str | Path, offset: float = 0.0) -> Path:
    """Write sentences as an SRT file. `offset` shifts timings (for clip-local SRTs)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lines: list[str] = []
    for i, sent in enumerate(sentences, start=1):
        start = max(0.0, sent.start - offset)
        end = max(start, sent.end - offset)
        lines.append(str(i))
        lines.append(f"{_fmt_ts(start)} --> {_fmt_ts(end)}")
        lines.append(sent.text)
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")
    return path
