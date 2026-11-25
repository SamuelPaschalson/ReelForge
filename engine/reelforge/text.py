"""Text utilities: sentence segmentation from word timings, and SRT output."""

from __future__ import annotations

from pathlib import Path

from .schemas import Sentence, Word

# A word ending a sentence (kept simple and language-agnostic enough for v1).
SENTENCE_ENDINGS = (".", "?", "!", "…", "。", "？", "！")
_CLAUSE_ENDINGS = (",", ";", ":", "\u2014", "\u2013", "\uff0c")  # comma, semicolon, colon, em/en dash, CJK comma
# Soft cap: past this, a monologue with no terminal punctuation is split at its
# most natural point (clause punctuation or the longest pause), not mid-phrase.
_MAX_SENTENCE_S = 14.0
# A pause this long between words is a sentence boundary even without punctuation.
_PAUSE_BREAK_S = 1.4


def ends_sentence(token: str) -> bool:
    return token.strip().strip("\"'”’)").endswith(SENTENCE_ENDINGS)


def _best_split(buf: list[Word]) -> int:
    """Index *after which* to split an over-long buffer.

    Prefers the latest clause punctuation in the back two-thirds, else the
    longest inter-word gap. Never returns the final index (so progress is made
    but the remainder keeps the trailing words together).
    """
    n = len(buf)
    if n < 2:
        return n - 1
    lo = max(0, n // 3)
    for i in range(n - 2, lo - 1, -1):
        if buf[i].text.strip().endswith(_CLAUSE_ENDINGS):
            return i
    best_i, best_gap = n - 2, -1.0
    for i in range(lo, n - 1):
        gap = buf[i + 1].start - buf[i].end
        if gap > best_gap:
            best_i, best_gap = i, gap
    return best_i


def segment_sentences(words: list[Word]) -> list[Sentence]:
    """Group words into sentences on terminal punctuation or long pauses, with a
    soft duration cap that splits at natural points.

    Boundaries matter downstream: clip selection snaps clip edges to these, so a
    clip never starts or ends mid-sentence (SPEC Section 5).
    """
    sentences: list[Sentence] = []
    buf: list[Word] = []

    def emit(chunk: list[Word]) -> None:
        text = " ".join(" ".join(w.text.strip() for w in chunk).split())
        if text:
            sentences.append(Sentence(start=chunk[0].start, end=chunk[-1].end, text=text))

    for idx, word in enumerate(words):
        buf.append(word)
        nxt = words[idx + 1] if idx + 1 < len(words) else None
        pause = (nxt.start - word.end) if nxt else 0.0
        if ends_sentence(word.text) or pause >= _PAUSE_BREAK_S:
            emit(buf)
            buf = []
            continue
        if (word.end - buf[0].start) >= _MAX_SENTENCE_S:
            cut = _best_split(buf)
            emit(buf[: cut + 1])
            buf = buf[cut + 1 :]
    if buf:
        emit(buf)
    return sentences


def _fmt_ts(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(
    sentences: list[Sentence],
    path: str | Path,
    offset: float = 0.0,
    clip_end: float | None = None,
) -> Path:
    """Write sentences as an SRT file. `offset` shifts timings (clip-local SRTs);
    `clip_end` clamps cues that run past the end of the clip."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lines: list[str] = []
    idx = 0
    for sent in sentences:
        start = max(0.0, sent.start - offset)
        end = sent.end - offset
        if clip_end is not None:
            end = min(end, clip_end - offset)
        if end <= start:
            continue
        idx += 1
        lines += [str(idx), f"{_fmt_ts(start)} --> {_fmt_ts(end)}", sent.text, ""]
    path.write_text("\n".join(lines), encoding="utf-8")
    return path
