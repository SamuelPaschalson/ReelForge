"""B-roll: short stock-footage cutaways over what the speaker is talking about.

  * moments   sentences that name something you can show, never in the opening
              seconds (the hook) or the last second, at least a few seconds apart;
  * queries   what to search for: one AI call per project for every clip's lines
              (cached), else the most concrete words in the sentence;
  * footage   Pexels (Pixabay as backup), both free for commercial use with no
              attribution required. Only the few seconds we use are fetched, already
              cropped to the clip's size, and shared between projects for 7 days.

The speaker's sound and the captions carry on over the cutaway (captions are drawn after).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

from ..media import ffmpeg_bin

LEVELS = {"light": (20.0, 3), "more": (9.0, 6)}  # one cutaway per N seconds, at most M per clip
MIN_GAP_S = 4.0
CUT_MIN_S, CUT_MAX_S = 1.6, 3.0
KEEP_DAYS = 7
UA = "RinDrow/1.0 (video editor)"

STOP = set("""
a about above after again against all almost also always am an and any are aren't around as at back be because been
before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down
during each even ever every few first for from further get gets getting go goes going gonna gone got gotta had hadn't
has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll
i'm i've if in into is isn't it it's its itself just kind know let let's like literally little lot lots made make
makes making many may maybe me might more most much must my myself need never next no nor not nothing now of off oh
ok okay on once one only or other ought our ours ourselves out over own people pretty probably put quite rather
really right said same say saying says see seen shan't she she'd she'll she's should shouldn't so some something
sometimes stuff such sure take tell than thank thanks that that's the their theirs them themselves then there
there's these they they'd they'll they're they've thing things think this those though thought through time times
to today too took under until up upon us very want wanted wants was wasn't way we we'd we'll we're we've well went
were weren't what what's when when's where where's which while who who's whom why why's will with won't would
wouldn't yeah yes yet you you'd you'll you're you've your yours yourself yourselves actually basically anyway
everyone everything someone somebody anything anybody guy guys man dude stuff kinda sorta whatever
across along among behind beside besides beyond inside outside within without toward towards onto upon via
already another anyone because cause either else enough except instead later least less maybe often perhaps
since still sure therefore unless whether whose yourself started start starts tried trying went goes looked
mean means meant feel feels guess look looks gonna wanna kind sort part type point reason idea thing
""".split())

SYSTEM = (
    "You pick stock-footage searches for short videos. For each numbered line, give a 1-3 word "
    "search for a stock video that shows what the line is about (a concrete scene, object or place: "
    "'city traffic night', 'stack of cash', 'ocean waves'), or an empty string when nothing visual "
    "fits (opinions, jokes, names of private people). Never people's names, brands or logos."
)
SCHEMA = {
    "type": "object",
    "properties": {"queries": {"type": "array", "items": {"type": "string"}}},
    "required": ["queries"],
}


def _words(text: str) -> list[str]:
    return re.findall(r"[A-Za-z][A-Za-z'-]+", text or "")


PAST = set("""
drove came became went saw took made said told gave found left felt kept ran sat stood knew thought brought bought
caught taught fought sought built sent spent lost meant met paid heard held led read wrote rode broke chose spoke stole
woke wore tore swore threw grew drew flew blew began sang rang swam drank sank shrank fell forgot gotten given taken
""".split())


def heuristic_query(text: str) -> str | None:
    """The last two concrete-looking words of a line (no AI): in English the thing being
    talked about usually comes late. Skips filler, -ly words and verb forms."""
    seen, out = set(), []
    for w in _words(text):
        lw = w.lower().strip("'-")
        if lw in STOP or lw in PAST or len(lw) < 4 or lw in seen or lw.endswith(("ly", "n't", "ed")):
            continue
        if lw.endswith("ing") and len(lw) < 7:
            continue
        seen.add(lw)
        out.append(lw)
    return " ".join(out[-2:]) if out else None


def pick_moments(sentences: list[tuple[float, float, str]], duration: float, hook_s: float = 0.0,
                 level: str = "light") -> list[dict]:
    """Cutaway slots on the clip timeline: [{t, d, text}], earliest first."""
    if level not in LEVELS or duration < 8:
        return []
    every, cap = LEVELS[level]
    want = max(1, min(cap, int(round(duration / every))))
    start_ok = max(2.0, hook_s + 0.4)
    slots = []
    for s, e, text in sentences:
        t = max(s + 0.15, start_ok)
        d = min(CUT_MAX_S, e - t)
        if d < CUT_MIN_S or t + d > duration - 1.0:
            continue
        score = len([w for w in _words(text) if w.lower() not in STOP and len(w) >= 4])
        if score:
            slots.append({"t": round(t, 3), "d": round(d, 3), "text": text.strip(), "score": score})
    chosen: list[dict] = []
    for sl in sorted(slots, key=lambda x: (-x["score"], x["t"])):
        if len(chosen) >= want:
            break
        if all(abs(sl["t"] - c["t"]) >= MIN_GAP_S + c["d"] for c in chosen):
            chosen.append(sl)
    return [{k: v for k, v in c.items() if k != "score"} for c in sorted(chosen, key=lambda x: x["t"])]


def ai_queries(lines: list[str], cfg, cache_path: Path, log=lambda m: None) -> dict[str, str]:
    """{line: query} for every line, one AI request for the lines not cached yet."""
    cache: dict[str, str] = {}
    try:
        cache = json.loads(cache_path.read_text("utf-8"))
    except (OSError, ValueError):
        pass
    todo = [x for x in dict.fromkeys(lines) if x and x not in cache][:300]
    if todo and cfg.llm_enabled:
        from ..llm import generate_json
        rows = "\n".join(f"{i}. {x[:220]}" for i, x in enumerate(todo))
        try:
            data = generate_json(f"{len(todo)} lines.\n<lines>\n{rows}\n</lines>", cfg, SYSTEM, SCHEMA, max_tokens=2500)
            got = data.get("queries") or []
            if len(got) == len(todo):
                for x, q in zip(todo, got):
                    q = re.sub(r"[^\w\s'-]", " ", str(q or "")).strip().lower()[:40]
                    cache[x] = " ".join(q.split()[:3])
                cache_path.parent.mkdir(parents=True, exist_ok=True)
                cache_path.write_text(json.dumps(cache, ensure_ascii=False), "utf-8")
            else:
                log("AI didn't answer for every line; using the words in each line")
        except Exception as exc:  # noqa: BLE001 - the words in the line still work
            log(f"AI search words failed ({str(exc)[:100]}); using the words in each line")
    return cache


def _get_json(url: str, headers: dict | None = None) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310 - fixed https hosts
        return json.loads(r.read().decode("utf-8"))


def search(query: str, portrait: bool) -> list[dict]:
    """Stock videos for a query: [{source, id, url, w, h, duration}] (best files first)."""
    out: list[dict] = []
    pk = os.environ.get("PEXELS_API_KEY", "").strip()
    if pk:
        try:
            q = urllib.parse.urlencode({"query": query, "per_page": 10, "orientation": "portrait" if portrait else "landscape",
                                        "size": "medium"})
            data = _get_json(f"https://api.pexels.com/videos/search?{q}", {"Authorization": pk})
            for v in data.get("videos") or []:
                files = [f for f in v.get("video_files") or [] if f.get("file_type") == "video/mp4" and f.get("link")
                         and f.get("height") and f.get("width")]
                if not files or (v.get("duration") or 0) < 3:
                    continue
                f = min(files, key=lambda f: abs(min(f["width"], f["height"]) - 1080))
                out.append({"source": "pexels", "id": str(v.get("id")), "url": f["link"], "w": f["width"],
                            "h": f["height"], "duration": v.get("duration")})
        except Exception:  # noqa: BLE001 - try the backup
            pass
    xk = os.environ.get("PIXABAY_API_KEY", "").strip()
    if not out and xk:
        try:
            q = urllib.parse.urlencode({"key": xk, "q": query[:100], "per_page": 10, "safesearch": "true"})
            data = _get_json(f"https://pixabay.com/api/videos/?{q}")
            for v in data.get("hits") or []:
                vids = v.get("videos") or {}
                f = vids.get("medium") or vids.get("large") or vids.get("small")
                if not f or not f.get("url") or (v.get("duration") or 0) < 3:
                    continue
                out.append({"source": "pixabay", "id": str(v.get("id")), "url": f["url"], "w": f.get("width") or 0,
                            "h": f.get("height") or 0, "duration": v.get("duration")})
            if portrait:
                out.sort(key=lambda x: -(x["h"] > x["w"]))
        except Exception:  # noqa: BLE001
            pass
    return out


def available() -> bool:
    return bool(os.environ.get("PEXELS_API_KEY", "").strip() or os.environ.get("PIXABAY_API_KEY", "").strip())


def _tidy(cache_dir: Path) -> None:
    cutoff = time.time() - KEEP_DAYS * 86400
    for f in cache_dir.glob("*"):
        try:
            if f.stat().st_mtime < cutoff:
                f.unlink()
        except OSError:
            pass


def fetch(query: str, w: int, h: int, cache_dir: Path, avoid: set[str] | None = None, log=lambda m: None) -> dict | None:
    """A ready cutaway for the query at w x h: {path, source, id, query}, or None."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    _tidy(cache_dir)
    portrait = h > w
    key = hashlib.sha1(f"{query}|{portrait}".encode()).hexdigest()[:16]
    found_path = cache_dir / f"q_{key}.json"
    try:
        found = json.loads(found_path.read_text("utf-8"))
    except (OSError, ValueError):
        found = search(query, portrait)
        if found:
            found_path.write_text(json.dumps(found), "utf-8")
    for v in found:
        tag = f"{v['source']}_{v['id']}"
        if avoid and tag in avoid:
            continue
        out = cache_dir / f"{tag}_{w}x{h}.mp4"
        if not out.exists():
            part = out.with_suffix(".part.mp4")
            cmd = [ffmpeg_bin(), "-y", "-v", "error", "-rw_timeout", "20000000", "-user_agent", UA,
                   "-ss", "0.5", "-t", f"{CUT_MAX_S + 0.5:.2f}", "-i", v["url"], "-an",
                   "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},fps=30,setsar=1,format=yuv420p",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", str(part)]
            try:
                subprocess.run(cmd, check=True, capture_output=True, timeout=90)
                part.replace(out)
            except Exception as exc:  # noqa: BLE001 - try the next result
                part.unlink(missing_ok=True)
                log(f"couldn't fetch a {v['source']} video ({str(exc)[:80]})")
                continue
        else:
            os.utime(out)  # still in use: keep it another week
        return {"path": str(out.resolve()), "source": v["source"], "id": v["id"], "query": query}
    return None


def plan_for_clip(sentences: list[tuple[float, float, str]], duration: float, hook_s: float, level: str,
                  queries: dict[str, str], w: int, h: int, cache_dir: Path,
                  overrides: list | None = None, log=lambda m: None) -> list[dict]:
    """The cutaways for one clip: [{t, d, path, query, source, id}].

    overrides (from the editor): a list of {t, query} replaces the automatic choice
    (an empty query drops that cutaway); an empty list means no B-roll on this clip.
    """
    if overrides is not None:
        slots = []
        for o in overrides[:8]:
            try:
                t, q = float(o.get("t")), str(o.get("query") or "").strip()[:40]
            except (AttributeError, TypeError, ValueError):
                continue
            if q and 0 <= t < duration - 1.0:
                slots.append({"t": round(t, 3), "d": round(min(CUT_MAX_S, duration - 1.0 - t), 3), "query": q})
    else:
        slots = []
        for m in pick_moments(sentences, duration, hook_s, level):
            q = queries.get(m["text"])
            if q is None:
                q = heuristic_query(m["text"])
            if q:
                slots.append({"t": m["t"], "d": m["d"], "query": q})
    out, used = [], set()
    for sl in slots:
        if sl["d"] < 1.0:
            continue
        got = fetch(sl["query"], w, h, cache_dir, avoid=used, log=log)
        if got:
            used.add(f"{got['source']}_{got['id']}")
            out.append({"t": sl["t"], "d": sl["d"], **got})
    return out
