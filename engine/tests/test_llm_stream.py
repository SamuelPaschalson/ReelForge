import io
import json

import pytest

from reelforge import llm


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def sse(*chunks):
    return FakeResp(b"".join(f"data: {json.dumps(c)}\r\n\r\n".encode() for c in chunks))


def test_gemini_streams_and_joins_the_text(monkeypatch):
    seen = []
    parts = [{"candidates": [{"content": {"parts": [{"text": '{"a": "' + "x" * 500}]}}]},
             {"candidates": [{"content": {"parts": [{"text": '"}'}]}, "finishReason": "STOP"}]}]
    monkeypatch.setattr(llm.urllib.request, "urlopen", lambda req, timeout: sse(*parts))
    out = llm.gemini_generate({}, "k", "gemini-x", progress=seen.append)
    text = out["candidates"][0]["content"]["parts"][0]["text"]
    assert json.loads(text)["a"] == "x" * 500
    assert out["candidates"][0]["finishReason"] == "STOP"
    assert seen  # progress was reported while it wrote


def test_a_slow_gemini_is_not_restarted_on_another_model(monkeypatch):
    calls = []

    class Slow(FakeResp):
        def __iter__(self):
            raise TimeoutError("timed out")

    def urlopen(req, timeout):
        calls.append(req.full_url)
        return Slow(b"")
    monkeypatch.setattr(llm.urllib.request, "urlopen", urlopen)
    with pytest.raises(RuntimeError, match="stopped answering"):
        llm.gemini_generate({}, "k", "gemini-x")
    assert len(calls) == 1


def test_provider_errors_read_as_sentences():
    e = llm._plain_error("claude", Exception("Error code: 401 - {'type': 'error', 'error': {'type': 'authentication_error', 'message': 'invalid x-api-key'}}"))
    assert str(e) == "Your Claude key was refused. Update it in Account settings."


def test_a_refused_key_goes_last_next_time(tmp_path, monkeypatch):
    import dataclasses
    from reelforge.config import Config
    cfg = dataclasses.replace(Config(), work_dir=tmp_path, llm_provider="claude", llm_fallback="gemini",
                              anthropic_api_key="sk-bad", gemini_api_key="g-ok")
    order = []

    def fake(prompt, c, system, schema, max_tokens, progress=None):
        order.append(c.llm_provider)
        if c.llm_provider == "claude":
            raise Exception("Error code: 401 - invalid x-api-key")
        return {"ok": True}
    monkeypatch.setattr(llm, "_generate_with", fake)
    assert llm.generate_json("p", cfg, "s", {}) == {"ok": True}
    assert order == ["claude", "gemini"]
    order.clear()
    assert llm.generate_json("p", cfg, "s", {}) == {"ok": True}
    assert order == ["gemini"]   # straight to the key that works
