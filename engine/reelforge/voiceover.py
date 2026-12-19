"""Voiceover: text to natural speech, locally, at no per-use cost.

Uses Kokoro-82M (Apache-2.0 weights) through kokoro-onnx on onnxruntime, so it runs on
the CPU with no API key and no credits. The model (~88 MB int8 + ~27 MB voices) is
downloaded once into engine/models/kokoro/ on first use (not committed).

Licence note: kokoro-onnx phonemises through phonemizer-fork / espeak-ng (GPL-3). That is
fine for server-side use; do not bundle it into the desktop app without a licence review.

Output: a 24 kHz mono WAV plus sentence timings [{text, start, end}], which the recap and
story-video steps use to time scenes and captions to the narration.
"""
from __future__ import annotations

import os
import re
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

from .media import ffmpeg_bin

MODEL_DIR = Path(__file__).resolve().parent.parent / "models" / "kokoro"
_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
MODEL_FILE = "kokoro-v1.0.int8.onnx"
VOICES_FILE = "voices-v1.0.bin"
SAMPLE_RATE = 24000

# Curated voices: id -> (label, language code for the phonemiser)
VOICES = {
    "af_heart": ("Heart (US, warm female)", "en-us"),
    "af_bella": ("Bella (US, bright female)", "en-us"),
    "af_nicole": ("Nicole (US, soft female)", "en-us"),
    "am_michael": ("Michael (US, calm male)", "en-us"),
    "am_fenrir": ("Fenrir (US, deep male)", "en-us"),
    "am_puck": ("Puck (US, lively male)", "en-us"),
    "bf_emma": ("Emma (UK, female)", "en-gb"),
    "bm_george": ("George (UK, storyteller male)", "en-gb"),
    "bm_fable": ("Fable (UK, male)", "en-gb"),
    # Other languages (language versions of recaps)
    "em_alex": ("Alex (Spanish, male)", "es"),
    "ef_dora": ("Dora (Spanish, female)", "es"),
    "ff_siwis": ("Siwis (French, female)", "fr-fr"),
    "pm_alex": ("Alex (Portuguese, male)", "pt-br"),
    "pf_dora": ("Dora (Portuguese, female)", "pt-br"),
    "hm_omega": ("Omega (Hindi, male)", "hi"),
    "hf_alpha": ("Alpha (Hindi, female)", "hi"),
    "im_nicola": ("Nicola (Italian, male)", "it"),
    "if_sara": ("Sara (Italian, female)", "it"),
    "zm_yunxi": ("Yunxi (Chinese, male)", "cmn"),
    "zf_xiaoxiao": ("Xiaoxiao (Chinese, female)", "cmn"),
}

# Languages a recap can be re-voiced in: name -> (Whisper code, free narrator voices, first is default)
LANGUAGES = {
    "English": ("en", ["am_michael", "bm_george", "af_heart"]),
    "Spanish": ("es", ["em_alex", "ef_dora"]),
    "French": ("fr", ["ff_siwis"]),
    "Portuguese": ("pt", ["pm_alex", "pf_dora"]),
    "Hindi": ("hi", ["hm_omega", "hf_alpha"]),
    "Italian": ("it", ["im_nicola", "if_sara"]),
    "Chinese": ("zh", ["zm_yunxi", "zf_xiaoxiao"]),
}


def voice_for(language: str, voice: str) -> str:
    """The voice to use for a language: the chosen one if it speaks it (or is ElevenLabs,
    which is multilingual), else that language's default narrator."""
    code, voices = LANGUAGES.get(language, LANGUAGES["English"])
    if is_elevenlabs(voice) or voice in voices:
        return voice
    if voice in VOICES and VOICES[voice][1].split("-")[0] == VOICES[voices[0]][1].split("-")[0]:
        return voice  # e.g. any US or UK narrator for English
    return voices[0]
DEFAULT_VOICE = "am_michael"
GAP_S = 0.18      # breath between sentences
MAX_CHARS = 20000  # one script; a 15-minute recap is ~2,300 words (~13k chars)

_kokoro = None

# ElevenLabs: the user's own key and voices ("el:<voice id>"). Billed by ElevenLabs to the
# key's owner; RinDrow never supplies a key for this.
EL_MODEL = os.environ.get("REELFORGE_ELEVENLABS_MODEL", "eleven_multilingual_v2")


def is_elevenlabs(voice: str) -> bool:
    return bool(re.fullmatch(r"el:[A-Za-z0-9]{8,40}", voice or ""))


def voice_ok(voice: str) -> bool:
    return voice in VOICES or (is_elevenlabs(voice) and bool(os.environ.get("ELEVENLABS_API_KEY")))


def voice_label(voice: str) -> str:
    return VOICES[voice][0] if voice in VOICES else "ElevenLabs voice" if is_elevenlabs(voice) else voice


def _elevenlabs_line(text: str, voice: str, speed: float, prev: str = "", nxt: str = ""):
    """One line from ElevenLabs as float32 PCM at SAMPLE_RATE. prev/next text keeps the
    delivery flowing across lines."""
    import json as _json
    import urllib.request

    import numpy as np
    body = {"text": text, "model_id": EL_MODEL,
            "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.35, "speed": min(1.2, max(0.7, speed))}}
    if prev:
        body["previous_text"] = prev[-400:]
    if nxt:
        body["next_text"] = nxt[:400]
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice[3:]}?output_format=pcm_{SAMPLE_RATE}",
        data=_json.dumps(body).encode(), method="POST",
        headers={"xi-api-key": os.environ.get("ELEVENLABS_API_KEY", ""), "Content-Type": "application/json"})
    last = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return np.frombuffer(r.read(), dtype=np.int16).astype(np.float32) / 32768.0
        except urllib.error.HTTPError as exc:
            detail = exc.read()[:300].decode("utf-8", "ignore")
            if exc.code in (401, 403):
                raise RuntimeError("ElevenLabs refused the key. Check it in Settings.") from exc
            if exc.code == 402 or "quota" in detail.lower():
                raise RuntimeError("Your ElevenLabs account is out of characters.") from exc
            last = RuntimeError(f"ElevenLabs error {exc.code}: {detail[:160]}")
        except Exception as exc:  # noqa: BLE001 - network hiccup: retry
            last = exc
        import time
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"ElevenLabs is not responding ({str(last)[:160]})")


def ensure_model(log=print) -> tuple[Path, Path]:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    out = []
    for name in (MODEL_FILE, VOICES_FILE):
        p = MODEL_DIR / name
        if not p.exists() or p.stat().st_size < 1_000_000:
            log(f"downloading voice model {name} (one time)")
            tmp = p.with_suffix(p.suffix + ".part")
            urllib.request.urlretrieve(_BASE + name, tmp)
            tmp.replace(p)
        out.append(p)
    return out[0], out[1]


def _engine(log=print):
    global _kokoro
    if _kokoro is None:
        from kokoro_onnx import Kokoro
        model, voices = ensure_model(log)
        _kokoro = Kokoro(str(model), str(voices))
    return _kokoro


def split_sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if not text:
        return []
    parts = re.split(r"(?<=[.!?…])\s+(?=[\"'(\[A-Z0-9])", text)
    out = []
    for p in parts:
        p = p.strip()
        # very long sentences are split at commas/semicolons so pacing stays natural
        while len(p) > 300:
            cut = max(p.rfind(", ", 0, 300), p.rfind("; ", 0, 300))
            if cut < 80:
                cut = p.rfind(" ", 0, 300)
            out.append(p[: cut + 1].strip())
            p = p[cut + 1:].strip()
        if p:
            out.append(p)
    return out


def synthesize(text: str, out_wav: str | Path, voice: str = DEFAULT_VOICE, speed: float = 1.0,
               log=print) -> list[dict]:
    """Speak the script into out_wav; return sentence timings."""
    import numpy as np
    import soundfile as sf

    if voice not in VOICES:
        raise ValueError(f"unknown voice '{voice}'")
    text = str(text or "")[:MAX_CHARS]
    sentences = split_sentences(text)
    if not sentences:
        raise ValueError("the script is empty")
    speed = min(1.4, max(0.7, float(speed)))
    k = _engine(log)
    lang = VOICES[voice][1]
    gap = np.zeros(int(GAP_S * SAMPLE_RATE), dtype=np.float32)
    chunks, timings, t = [], [], 0.0
    for i, s in enumerate(sentences):
        audio, sr = k.create(s, voice=voice, speed=speed, lang=lang)
        audio = np.asarray(audio, dtype=np.float32)
        dur = len(audio) / sr
        timings.append({"text": s, "start": round(t, 3), "end": round(t + dur, 3)})
        chunks.append(audio)
        chunks.append(gap)
        t += dur + GAP_S
        if (i + 1) % 10 == 0:
            log(f"voiceover {i + 1}/{len(sentences)} sentences")
    out_wav = Path(out_wav)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_wav), np.concatenate(chunks), SAMPLE_RATE)
    return timings


LINE_GAP_S = 0.35  # pause between narration lines
POOL_MIN_LINES = 6  # longer scripts are voiced by 2 worker processes (~1.35x faster on 8 cores)

_wk = None


def _worker_init(threads: int) -> None:
    global _wk
    import onnxruntime as ort
    from kokoro_onnx import Kokoro
    o = ort.SessionOptions()
    o.intra_op_num_threads = threads
    o.inter_op_num_threads = 1
    model, voices = MODEL_DIR / MODEL_FILE, MODEL_DIR / VOICES_FILE
    _wk = Kokoro.from_session(ort.InferenceSession(str(model), o, providers=["CPUExecutionProvider"]), str(voices))


def _worker_speak(job: tuple[str, str, float, str]):
    import numpy as np
    text, voice, speed, lang = job
    audio, _sr = _wk.create(text, voice=voice, speed=speed, lang=lang)
    return np.asarray(audio, dtype=np.float32)


def synthesize_lines(lines: list[str], out_wav: str | Path, voice: str = DEFAULT_VOICE, speed: float = 1.0,
                     log=print, pauses: list[float] | None = None, keep_cache: bool = False) -> list[tuple[float, float]]:
    """Speak each line in turn into one WAV. Returns contiguous (start, end) spans per line
    (each span includes the pause after it), so footage timed to the spans fills the
    whole narration with no drift."""
    import numpy as np
    import soundfile as sf

    if voice not in VOICES and not is_elevenlabs(voice):
        raise ValueError(f"unknown voice '{voice}'")
    if not any(str(x or "").strip() for x in lines):
        raise ValueError("the script is empty")
    speed = min(1.4, max(0.7, float(speed)))
    if is_elevenlabs(voice):
        return _elevenlabs_lines(lines, out_wav, voice, speed, log, pauses)
    lang = VOICES[voice][1]
    sgap = np.zeros(int(GAP_S * SAMPLE_RATE), dtype=np.float32)
    lgap = np.zeros(int(LINE_GAP_S * SAMPLE_RATE), dtype=np.float32)
    per_line = [split_sentences(line) for line in lines]
    jobs = [(sent, voice, speed, lang) for sents in per_line for sent in sents]
    # Each voiced sentence is kept until the whole narration is written, so a job that is
    # stopped (a server restart, Try again) carries on where it was instead of starting over.
    import hashlib
    import json as _json
    import shutil
    cache = Path(out_wav).parent / "_tts"
    cache.mkdir(parents=True, exist_ok=True)
    files = [cache / f"{hashlib.sha1(_json.dumps(j).encode()).hexdigest()[:20]}.npy" for j in jobs]
    results: list = [None] * len(jobs)
    for i, f in enumerate(files):
        if f.exists():
            try:
                results[i] = np.load(f)
            except (OSError, ValueError):
                results[i] = None
    todo = [i for i, r in enumerate(results) if r is None]
    total, done = len(jobs), len(jobs) - len(todo)
    if done:
        log(f"[recap] reusing {done} of {total} voiced sentences")
    step = max(1, total // 12)

    def keep(i: int, audio) -> None:
        nonlocal done
        audio = np.asarray(audio, dtype=np.float32)
        results[i] = audio
        tmp = files[i].with_suffix(".part.npy")
        np.save(tmp, audio)
        tmp.replace(files[i])
        done += 1
        if done % step == 0 or done == total:
            log(f"[recap] voicing sentence {done} of {total}")

    if len(todo) >= POOL_MIN_LINES:
        import os
        from concurrent.futures import ProcessPoolExecutor, as_completed
        ensure_model(log)
        threads = max(1, (os.cpu_count() or 4) // 2)
        with ProcessPoolExecutor(2, initializer=_worker_init, initargs=(threads,)) as ex:
            futs = {ex.submit(_worker_speak, jobs[i]): i for i in todo}
            for fut in as_completed(futs):
                keep(futs[fut], fut.result())
    elif todo:
        k = _engine(log)
        for i in todo:
            keep(i, k.create(jobs[i][0], voice=voice, speed=speed, lang=lang)[0])
    spoken = iter(results)
    chunks, spans, n = [], [], 0
    for i, sents in enumerate(per_line):
        start = n / SAMPLE_RATE
        for j, _sent in enumerate(sents):
            audio = next(spoken)
            chunks.append(audio)
            n += len(audio)
            if j + 1 < len(sents):
                chunks.append(sgap)
                n += len(sgap)
        g = lgap if not pauses or i >= len(pauses) else np.zeros(int(pauses[i] * SAMPLE_RATE), dtype=np.float32)
        chunks.append(g)
        n += len(g)
        spans.append((round(start, 3), round(n / SAMPLE_RATE, 3)))
    out_wav = Path(out_wav)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_wav), np.concatenate(chunks), SAMPLE_RATE)
    if keep_cache:   # Recap Studio: an edited line re-voices only itself; drop sentences no longer used
        wanted = {f.name for f in files}
        for f in cache.glob("*.npy"):
            if f.name not in wanted:
                f.unlink(missing_ok=True)
    else:
        shutil.rmtree(cache, ignore_errors=True)
    return spans


def _elevenlabs_lines(lines, out_wav, voice, speed, log, pauses):
    """Same output as the Kokoro path: one WAV, contiguous spans per line incl. its pause.
    Whole lines are sent (ElevenLabs paces sentences itself), 3 at a time."""
    import numpy as np
    import soundfile as sf
    from concurrent.futures import ThreadPoolExecutor
    texts = [str(x or "").strip() for x in lines]
    jobs = [(t, texts[i - 1] if i else "", texts[i + 1] if i + 1 < len(texts) else "") for i, t in enumerate(texts)]
    done = [0]

    def speak(job):
        a = _elevenlabs_line(job[0], voice, speed, job[1], job[2]) if job[0] else np.zeros(1, np.float32)
        done[0] += 1
        if done[0] % 10 == 0:
            log(f"voiceover {done[0]}/{len(jobs)} lines (ElevenLabs)")
        return a
    with ThreadPoolExecutor(3) as ex:
        spoken = list(ex.map(speak, jobs))
    chunks, spans, n = [], [], 0
    for i, audio in enumerate(spoken):
        start = n / SAMPLE_RATE
        gap = np.zeros(int((pauses[i] if pauses and i < len(pauses) else LINE_GAP_S) * SAMPLE_RATE), np.float32)
        chunks += [audio, gap]
        n += len(audio) + len(gap)
        spans.append((round(start, 3), round(n / SAMPLE_RATE, 3)))
    out_wav = Path(out_wav)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_wav), np.concatenate(chunks), SAMPLE_RATE)
    return spans


def insert_silences(wav: str | Path, at: list[tuple[float, float]]) -> None:
    """Insert silence into a WAV: at = [(time in the original, seconds)], in order."""
    import numpy as np
    import soundfile as sf
    x, sr = sf.read(str(wav), dtype="float32")
    parts, last = [], 0
    for t, d in sorted(at):
        i = min(len(x), int(round(t * sr)))
        parts += [x[last:i], np.zeros((int(round(d * sr)),) + x.shape[1:], dtype=np.float32)]
        last = i
    parts.append(x[last:])
    sf.write(str(wav), np.concatenate(parts), sr)


def mix_under(bed: str | Path, voice: str | Path, out: str | Path, bed_db: float = -16.0) -> Path:
    """Lay the narration over a bed (film audio or music), ducking the bed while the voice talks.

    The bed is lowered overall and squeezed further by a sidechain compressor keyed on the
    voice, so the story audio breathes back up in the gaps between lines.
    """
    fc = (f"[0:a]volume={bed_db}dB,aresample=48000[bed];"
          f"[1:a]aresample=48000,asplit=2[v][k0];[k0]apad[key];"  # key padded: the bed outlives the voice
          f"[bed][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[duck];"
          f"[duck][v]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[a]")
    out = Path(out)
    cmd = [ffmpeg_bin(), "-y", "-v", "error", "-i", str(bed), "-i", str(voice),
           "-filter_complex", fc, "-map", "[a]", "-ac", "2", "-c:a", "aac", "-b:a", "192k", str(out)]
    subprocess.run(cmd, check=True, capture_output=True)
    return out
