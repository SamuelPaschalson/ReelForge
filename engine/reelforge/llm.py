"""LLM clip scoring — the second half of the hybrid selection (SPEC Section 5).

Called only when a provider key is configured (default provider: Claude). The
heuristic layer always runs and is the fallback; this re-scores the strongest
heuristic candidates for genuine "is this a good standalone clip" judgement.

Design notes:
  * Only the top-K heuristic candidates are sent, to control cost — we never ask
    the LLM to read the whole transcript, only short candidate windows.
  * Uses a cheap current-gen model (claude-haiku-5-5) — appropriate for a bulk
    LLM-judge task.
  * Robust JSON parsing (tolerant of code fences / prose) so a formatting wobble
    degrades to "no LLM score for this clip", never a crash.
"""

from __future__ import annotations

import json
import re
from typing import Callable

from .config import Config
from .schemas import ClipCandidate, LLMScore

ProgressFn = Callable[[str], None]

# Cap how many candidates we send to the LLM per run (cost control).
TOP_K = 30
# Truncate each candidate transcript to keep the prompt bounded.
_MAX_TRANSCRIPT_CHARS = 700

_SYSTEM = (
    "You are an expert short-form video editor who selects viral clips from long "
    "videos. You judge whether a transcript excerpt works as a standalone clip for "
    "TikTok, Reels, or Shorts. You are strict: a clip that starts mid-thought, "
    "lacks a hook, or needs outside context scores low, even if the words are "
    "interesting. Respond with JSON only."
)


def _build_prompt(candidates: list[ClipCandidate]) -> str:
    lines = [
        "Score each candidate clip below. For each, return:",
        "  hook (0-100): strength of the opening line as a scroll-stopper",
        "  completeness (0-100): is it a complete, self-contained thought",
        "  info_value (0-100): how interesting / valuable the content is",
        "  standalone (true/false): does it make sense without outside context",
        "  score (0-100): overall quality as a short-form clip",
        "  reason: one short sentence",
        "  title: a punchy <=60 char title for the clip",
        "",
        'Return ONLY JSON: {"clips":[{"id","hook","completeness","info_value",'
        '"standalone","score","reason","title"}, ...]}',
        "",
        "Candidates:",
    ]
    for c in candidates:
        text = c.transcript[:_MAX_TRANSCRIPT_CHARS].replace("\n", " ")
        lines.append(f'- id={c.id} duration={c.duration:.0f}s: "{text}"')
    return "\n".join(lines)


def _extract_json(text: str) -> dict:
    """Parse a JSON object from the model output, tolerant of code fences/prose."""
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"\n?```$", "", text).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            return json.loads(text[start : end + 1])
        raise


def _score_claude(prompt: str, cfg: Config) -> dict:
    import anthropic

    client = anthropic.Anthropic(api_key=cfg.anthropic_api_key) if cfg.anthropic_api_key else anthropic.Anthropic()
    resp = client.messages.create(
        model=cfg.llm_model,
        max_tokens=4000,
        system=_SYSTEM,
        output_config={"effort": "low"},
        messages=[{"role": "user", "content": prompt}],
    )
    text = "".join(b.text for b in resp.content if getattr(b, "type", None) == "text")
    return _extract_json(text)


def score_candidates_llm(
    candidates: list[ClipCandidate],
    cfg: Config,
    progress: ProgressFn | None = None,
) -> dict[str, tuple[LLMScore, str | None]]:
    """Return {candidate_id: (LLMScore, suggested_title)} for the top-K candidates.

    On any failure, returns what succeeded (possibly empty) — the caller then
    falls back to heuristic-only scoring for the rest.
    """
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    if cfg.llm_provider != "claude":
        log(f"LLM provider '{cfg.llm_provider}' not implemented — heuristic only")
        return {}

    top = sorted(candidates, key=lambda c: c.scores.heuristic.total, reverse=True)[:TOP_K]
    if not top:
        return {}

    log(f"scoring top {len(top)} candidates with {cfg.llm_model}...")
    try:
        data = _score_claude(_build_prompt(top), cfg)
    except Exception as exc:  # noqa: BLE001 - LLM is best-effort; heuristic covers us
        log(f"LLM scoring failed ({exc}); continuing heuristic-only")
        return {}

    results: dict[str, tuple[LLMScore, str | None]] = {}
    for item in data.get("clips", []):
        cid = item.get("id")
        if not cid:
            continue
        total = float(item.get("score", 0) or 0)
        results[cid] = (
            LLMScore(
                hook=float(item.get("hook", 0) or 0),
                completeness=float(item.get("completeness", 0) or 0),
                info_value=float(item.get("info_value", 0) or 0),
                standalone=bool(item.get("standalone", False)),
                total=total,
                reason=str(item.get("reason", ""))[:300],
            ),
            (str(item.get("title")).strip() or None) if item.get("title") else None,
        )
    log(f"LLM scored {len(results)} candidates")
    return results
