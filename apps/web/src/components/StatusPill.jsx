import { Spinner } from "./Icons.jsx";

const MAP = {
  queued: ["Queued", "text-ink-500 border-line bg-cream-100"],
  running: ["Processing", "text-clay-600 border-clay/30 bg-clay-100"],
  done: ["Ready", "text-pine border-pine/25 bg-pine-100"],
  error: ["Failed", "text-clay-600 border-clay/30 bg-clay-100"],
};

export default function StatusPill({ status }) {
  const [label, cls] = MAP[status] || MAP.queued;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${cls}`}>
      {status === "running" && <Spinner width="12" height="12" />}
      {label}
    </span>
  );
}
