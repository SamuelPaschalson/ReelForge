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
    if (sub === "ai") {
      const m = text.match(/^(\w+) failed \((.*)\); switching to (\w+)/);
      const cap = (x) => (x === "claude" ? "Claude" : x === "gemini" ? "Gemini" : x);
      if (m) return /refused|401|invalid x-api-key|not valid/i.test(m[2])
        ? `Your ${cap(m[1])} key was refused, using ${cap(m[3])} instead`
        : `${cap(m[1])} didn't answer, using ${cap(m[3])} instead`;
      return null;
    }
    if (sub === "llm") {
      if (/^scoring/.test(text)) return "AI is reviewing the best moments…";
      if (/reusing/.test(text)) return "Reusing saved AI scores";
      if (/scored/.test(text)) return "AI review complete";
      if (/failed/.test(text)) return "AI review unavailable, using local scoring";
      return null;
    }
    // recaps and story videos: the script is written here, with live progress
    const w = text.match(/^writing the script (\d+)%/);
    if (w) return `Writing the script… ${w[1]}%`;
    if (/^writing (your|a) /.test(text)) return "Writing the script…";
    const ready = text.match(/^script ready: (\d+) lines/);
    if (ready) return `Script ready: ${ready[1]} lines`;
    if (/^translating the recap/.test(text)) return "Translating the recap…";
    if (/^translating lines/.test(text)) return `Translating ${text.replace(/^translating /, "")}…`;
    if (/^\d+ of \d+ film moments found/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1);
    if (/^no speech in this video/.test(text)) return "No speech in this video: no captions to add";
    const parts = text.match(/^splitting into (\d+) parts? of about ([\d:]+)/);
    if (parts) return `Splitting into ${parts[1]} part${parts[1] === "1" ? "" : "s"} of about ${parts[2]}`;
    if (/^adding \d+ extra pick/.test(text)) return `Adding ${text.match(/(\d+)/)[1]} extra picks, as you asked`;
    const sel = text.match(/(\d+) candidates -> (\d+) selected/);
    if (sel) return `Picked ${sel[2]} clips from ${Number(sel[1]).toLocaleString()} candidates`;
    if (state.mode === "recap" || state.mode === "story") return null; // keep "Writing the script…"
    return "Finding the best moments…";
  }
  if (stage === "render") {
    const n = clip ? parseInt(clip.split("_")[1], 10) : null;
    const of = state.totalClips ? ` of ${state.totalClips}` : "";
    const unit = state.mode === "parts" ? "Part" : "Clip";
    if (token === "qa" && clip) return ev.clipDone?.ok ? `${unit} ${n}${of} ready` : `${unit} ${n}${of} needs attention`;
    if (token === "translate") return "Translating captions…";
    if (token === "reframe" && clip) return /^split screen/.test(text) ? `Split screen for clip ${n}${of}: two speakers` : `Tracking faces for clip ${n}${of}…`;
    if (token === "render" && clip) {
      if (/unchanged/.test(text)) return `Clip ${n}${of} already done`;
      if (/^making a copy without captions/.test(text)) return "Making a copy without captions for Shorts…";
      const cp = text.match(/^clean copy: rendering (\d+)%/);
      if (cp) return `Making a copy without captions for Shorts… ${cp[1]}%`;
      if (/^clean copy:/.test(text)) return null;
      const rp = text.match(/^rendering (\d+)%/);
      return rp ? `Rendering clip ${n}${of}… ${rp[1]}%` : `Rendering clip ${n}${of}…`;
    }
    if (token === "done") return state.mode === "parts" ? "All parts rendered" : "All clips rendered";
    if (!clip) { // recap and story steps
      const vs = text.match(/^voicing sentence (\d+) of (\d+)/);
      if (vs) return `Recording the narration… ${vs[1]} of ${vs[2]} sentences`;
      const re = text.match(/^reusing (\d+) of (\d+) voiced/);
      if (re) return `Picking up the narration where it stopped (${re[1]} of ${re[2]} done)`;
      const v = text.match(/^voicing (\d+) lines/);
      if (v) return `Recording the narration (${v[1]} lines)…`;
      const c = text.match(/^cut (\d+)\/(\d+)/);
      if (c) return `Cutting scenes… ${c[1]} of ${c[2]}`;
      const cs = text.match(/^cutting (\d+) excerpts/);
      if (cs) return `Cutting ${cs[1]} scenes from the video…`;
      if (/^mixing the narration/.test(text)) return "Mixing the narration over the film sound…";
      if (/^timing every word/.test(text)) return "Timing the captions…";
      if (/^black bars removed/.test(text)) return "Black bars removed";
      if (/^transformation score/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1);
    }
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
