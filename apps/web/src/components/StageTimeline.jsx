import { CheckIcon, Spinner } from "./Icons.jsx";

const LABELS = {
  ingest: ["Ingest", "Load or download the video"],
  transcribe: ["Transcribe", "Word-level speech to text"],
  analyze: ["Analyze", "Speech segments + scene cuts"],
  select: ["Find clips", "Score and rank moments"],
  render: ["Reframe & caption", "Track faces, burn captions, QA"],
};
const PARTS_LABELS = { ...LABELS, select: ["Plan parts", "Balanced cuts at natural pauses"] };

function Dot({ state }) {
  if (state === "done") {
    return (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pine text-white shadow-soft">
        <CheckIcon width="17" height="17" />
      </span>
    );
  }
  if (state === "running") {
    return (
      <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-clay text-white shadow-clay">
        <span className="absolute inset-0 animate-ping-soft rounded-full bg-clay/40" />
        <Spinner width="17" height="17" />
      </span>
    );
  }
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-line bg-paper">
      <span className="h-2 w-2 rounded-full bg-cream-200" />
    </span>
  );
}

// Horizontal stepper on tablet/desktop, vertical list on phones.
export default function StageTimeline({ stages, mode = "clips" }) {
  const labels = mode === "parts" ? PARTS_LABELS : LABELS;
  return (
    <>
      <ol className="hidden items-start md:flex">
        {stages.map((s, i) => {
          const [label, hint] = labels[s.key] || [s.key, ""];
          return (
            <li key={s.key} className="flex flex-1 items-start last:flex-none">
              <div className="flex w-28 flex-col items-center text-center lg:w-32">
                <Dot state={s.state} />
                <span className={`mt-2.5 text-[13px] font-semibold ${s.state === "pending" ? "text-ink-400" : "text-ink"}`}>{label}</span>
                <span className="mt-0.5 text-[11px] leading-tight text-ink-400">{hint}</span>
              </div>
              {i < stages.length - 1 && (
                <div className="mt-[18px] h-0.5 flex-1 overflow-hidden rounded-full bg-cream-200">
                  <div className={`h-full rounded-full bg-pine transition-all duration-700 ${s.state === "done" ? "w-full" : "w-0"}`} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <ol className="space-y-3 md:hidden">
        {stages.map((s) => {
          const [label, hint] = labels[s.key] || [s.key, ""];
          return (
            <li key={s.key} className="flex items-center gap-3">
              <Dot state={s.state} />
              <div>
                <p className={`text-sm font-semibold ${s.state === "pending" ? "text-ink-400" : "text-ink"}`}>{label}</p>
                <p className="text-xs text-ink-400">{hint}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
