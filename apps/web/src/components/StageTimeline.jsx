import { CheckIcon, Spinner } from "./Icons.jsx";

const LABELS = {
  ingest: "Ingest",
  transcribe: "Transcribe",
  analyze: "Analyze",
  select: "Find clips",
  render: "Reframe & caption",
};

function Dot({ state }) {
  if (state === "done") {
    return (
      <span className="grid h-9 w-9 place-items-center rounded-full bg-pine text-white shadow-soft">
        <CheckIcon width="18" height="18" />
      </span>
    );
  }
  if (state === "running") {
    return (
      <span className="grid h-9 w-9 place-items-center rounded-full border border-clay/50 bg-clay-100 text-clay">
        <Spinner width="18" height="18" />
      </span>
    );
  }
  return (
    <span className="grid h-9 w-9 place-items-center rounded-full border border-line bg-cream-50 text-ink-400">
      <span className="h-2 w-2 rounded-full bg-cream-200" />
    </span>
  );
}

export default function StageTimeline({ stages, message }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-1">
        {stages.map((s, i) => (
          <div key={s.key} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-2 text-center">
              <Dot state={s.state} />
              <span className={`text-[11px] font-medium ${s.state === "pending" ? "text-ink-400" : "text-ink-700"}`}>
                {LABELS[s.key]}
              </span>
            </div>
            {i < stages.length - 1 && (
              <div className="mx-2 mb-6 h-px flex-1 bg-line">
                <div className={`h-px bg-pine transition-all duration-500 ${s.state === "done" ? "w-full" : "w-0"}`} />
              </div>
            )}
          </div>
        ))}
      </div>
      {message && (
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-sm text-ink-500">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-clay" />
          {message}
        </p>
      )}
    </div>
  );
}
