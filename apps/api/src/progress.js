// Parse the engine's stdout protocol into UI progress. Pure functions (tested).
//
// The engine prints lines like:
//   [ingest] download progress 40%
//   [transcribe] progress 35%
//   [select:llm] scoring 36 diverse candidates with claude-haiku-5-5...
//   [render] 8 clips to render
//   [reframe clip_03] face (yunet) in 40/44 samples ...
//   [qa clip_03] OK
//   [done] 8 clips ready

export const STAGES = ["ingest", "transcribe", "analyze", "select", "render"];

// Share of the overall progress bar per stage (sums to 100). Transcription is
// by far the slowest step on CPU.
const WEIGHTS = { ingest: 6, transcribe: 54, analyze: 8, select: 4, render: 28 };
const STAGE_START = STAGES.reduce((acc, s, i) => {
  acc[s] = i === 0 ? 0 : acc[STAGES[i - 1]] + WEIGHTS[STAGES[i - 1]];
  return acc;
}, {});

const TOKEN_TO_STAGE = {
  ingest: "ingest", transcribe: "transcribe", analyze: "analyze", select: "select",
  plan: "render", reframe: "render", render: "render", caption: "render", qa: "render", done: "render",
  translate: "render",
};

export function parseLine(line) {
  const m = String(line).match(/^\[([a-z]+)(?::([a-z]+))?(?:\s+(clip_\d+))?\]\s*(.*)$/i);
  if (!m) return null;
  const token = m[1].toLowerCase();
  const stage = TOKEN_TO_STAGE[token];
  if (!stage) return null;
  const sub = m[2]?.toLowerCase() || null;
  const clip = m[3] || null;
  const rest = m[4] || "";
  const out = { stage, token, sub, clip, text: rest };

  const pct = rest.match(/progress (\d{1,3})%/);
  if (pct) out.stagePct = Math.min(100, parseInt(pct[1], 10));
  const total = token === "render" && !clip && rest.match(/^(\d+) clips to render/);
  if (total) out.totalClips = parseInt(total[1], 10);
  if (token === "qa" && clip) out.clipDone = { clip, ok: /^OK/.test(rest) };
  if (token === "done") out.done = true;
  return out;
}

export function overallPct(stage, stagePct = 0) {
  if (!(stage in WEIGHTS)) return 0;
  return Math.round(STAGE_START[stage] + (WEIGHTS[stage] * Math.max(0, Math.min(100, stagePct))) / 100);
}

// Friendly, non-technical status for the UI. Returns null for noise.
export function friendly(ev, state = {}) {
  const { stage, token, sub, clip, text } = ev;
  if (token === "ingest") {
    if (/^download progress/.test(text)) {
      // "download progress 42% 1.20 GB of 2.40 GB, 12.3 MB/s, about 2 min left"
      const detail = text.replace(/^download progress \d{1,3}%\s*/, "").split(", ").filter(Boolean).join(" · ");
      return `Downloading the video… ${ev.stagePct}%${detail ? ` · ${detail}` : ""}`;
    }
    if (/^downloading:/.test(text)) return `Downloading “${text.replace(/^downloading:\s*/, "")}”`;
    if (/^duration=/.test(text)) {
      const d = text.match(/duration=([\d.]+)s/);
      return d ? `Video loaded (${fmtDur(parseFloat(d[1]))})` : "Video loaded";
    }
    return "Preparing your video…";
  }
  if (token === "transcribe") {
    if (ev.stagePct != null) return `Transcribing the audio… ${ev.stagePct}%`;
    if (/reusing/.test(text)) return "Reusing the saved transcript";
    if (/loading whisper/.test(text)) return "Loading the speech model…";
    if (/^done:/.test(text)) {
      const w = text.match(/(\d+) words/);
      return w ? `Transcribed ${Number(w[1]).toLocaleString()} words` : "Transcription done";
    }
    return "Transcribing the audio…";
  }
  if (token === "analyze") {
    if (/scene cuts/.test(text) && /found/.test(text)) return `Found ${text.match(/(\d+)/)?.[1] ?? "some"} scene cuts`;
    return "Analyzing speech and scenes…";
  }
  if (token === "select") {
    if (sub === "llm") {
      if (/^scoring/.test(text)) return "AI is reviewing the best moments…";
      if (/reusing/.test(text)) return "Reusing saved AI scores";
      if (/scored/.test(text)) return "AI review complete";
      if (/failed/.test(text)) return "AI review unavailable, using local scoring";
      return null;
    }
    const parts = text.match(/^splitting into (\d+) parts? of about ([\d:]+)/);
    if (parts) return `Splitting into ${parts[1]} part${parts[1] === "1" ? "" : "s"} of about ${parts[2]}`;
    if (/^adding \d+ extra pick/.test(text)) return `Adding ${text.match(/(\d+)/)[1]} extra picks, as you asked`;
    const sel = text.match(/(\d+) candidates -> (\d+) selected/);
    if (sel) return `Picked ${sel[2]} clips from ${Number(sel[1]).toLocaleString()} candidates`;
    return "Finding the best moments…";
  }
  if (stage === "render") {
    const n = clip ? parseInt(clip.split("_")[1], 10) : null;
    const of = state.totalClips ? ` of ${state.totalClips}` : "";
    const unit = state.mode === "parts" ? "Part" : "Clip";
    if (token === "qa" && clip) return ev.clipDone?.ok ? `${unit} ${n}${of} ready` : `${unit} ${n}${of} needs attention`;
    if (token === "translate") return "Translating captions…";
    if (token === "reframe" && clip) return /^split screen/.test(text) ? `Split screen for clip ${n}${of}: two speakers` : `Tracking faces for clip ${n}${of}…`;
    if (token === "render" && clip) return /unchanged/.test(text) ? `Clip ${n}${of} already done` : `Rendering clip ${n}${of}…`;
    if (token === "done") return state.mode === "parts" ? "All parts rendered" : "All clips rendered";
    if (ev.totalClips) return `Rendering ${ev.totalClips} clips…`;
    return null;
  }
  return null;
}

function fmtDur(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.round(s % 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
}
