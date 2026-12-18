import { useState } from "react";
import { CheckIcon, CopyIcon } from "./Icons.jsx";

// Full breakdown of a reference Short: every shot and its job, then an original shot list
// for the user's own topic in the same rhythm. Only structure and style carry over.
const ROLE_NAMES = { hook: "Hook", setup: "Setup", build: "Build", turn: "Turn", payoff: "Payoff", cta: "Call to action", other: "Other" };
const ROLE_TONE = {
  hook: "bg-clay/10 text-clay-600", payoff: "bg-pine-100 text-pine-600", turn: "bg-honey/15 text-[#9a5a00]",
  cta: "bg-magenta-100/60 text-magenta",
};
const sec = (s) => `${Number(s || 0).toFixed(1)}s`;

export default function StyleBreakdown({ breakdown: bd, shotList }) {
  const [copied, setCopied] = useState(false);
  const [showRef, setShowRef] = useState(!bd.plan?.length);
  if (!bd?.shots?.length) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(shotList || ""); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  let at = 0;
  return (
    <div className="mt-2 grid gap-4 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-ink">{bd.shots.length === 1 ? `One continuous shot, ${sec(bd.duration)}` : `${bd.shots.length} shots in ${sec(bd.duration)}, about ${sec(bd.avgShotS)} each`}</p>
          {bd.hook && <p className="mt-1 text-ink-600"><b className="text-ink">Hook:</b> {bd.hook}</p>}
          {bd.structure && <p className="mt-0.5 text-ink-600"><b className="text-ink">Shape:</b> {bd.structure}</p>}
        </div>
        <button type="button" onClick={copy} className="btn-ghost px-3 py-2 text-sm">
          {copied ? <CheckIcon width="14" height="14" /> : <CopyIcon width="14" height="14" />} {copied ? "Copied" : "Copy shot list"}
        </button>
      </div>

      {bd.plan?.length > 0 && (
        <div>
          <p className="label">Your video: {bd.topic}</p>
          <ol className="grid gap-2">
            {bd.plan.map((p, i) => {
              const from = at;
              at += p.seconds;
              const ref = p.ref ? bd.shots[p.ref - 1] : null;
              return (
                <li key={i} className="grid gap-1 rounded-lg bg-cream-50 px-3 py-2 text-sm sm:grid-cols-[88px_1fr]">
                  <span className="text-xs font-semibold tabular-nums text-ink-400">{i + 1}. {sec(from)}-{sec(at)}</span>
                  <div className="min-w-0">
                    <p className="text-ink"><b>Show:</b> {p.show}</p>
                    {p.say && <p className="text-ink-600"><b className="text-ink">Say:</b> "{p.say}"</p>}
                    {p.text && <p className="text-ink-600"><b className="text-ink">On screen:</b> {p.text}</p>}
                    {ref && <p className="mt-0.5 text-xs text-ink-400">Like shot {ref.n}: {ROLE_NAMES[ref.role]?.toLowerCase()}, {ref.camera}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div>
        <button type="button" onClick={() => setShowRef((v) => !v)} className="text-xs font-semibold text-clay-600 hover:underline">
          {showRef ? "Hide the reference's shots" : "See the reference shot by shot"}
        </button>
        {showRef && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-ink-400">
                <tr><th className="py-1 pr-2 font-semibold">#</th><th className="pr-2 font-semibold">Time</th><th className="pr-2 font-semibold">Job</th>
                  <th className="pr-2 font-semibold">Seen</th><th className="pr-2 font-semibold">Camera</th><th className="pr-2 font-semibold">On screen</th><th className="font-semibold">Why it works</th></tr>
              </thead>
              <tbody>
                {bd.shots.map((s) => (
                  <tr key={s.n} className="border-t border-line align-top text-ink-600" title={s.said || undefined}>
                    <td className="py-1.5 pr-2 tabular-nums">{s.n}</td>
                    <td className="pr-2 tabular-nums">{sec(s.start)}-{sec(s.end)}</td>
                    <td className="pr-2"><span className={`badge border-transparent ${ROLE_TONE[s.role] || "bg-cream-100 text-ink-500"}`}>{ROLE_NAMES[s.role] || s.role}</span></td>
                    <td className="pr-2">{s.seen}</td>
                    <td className="pr-2">{s.camera}</td>
                    <td className="pr-2">{s.overlay || "none"}</td>
                    <td>{s.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-[11px] text-ink-400">Only the structure and style carry over. Film your own shots and use your own words, so the video is yours.</p>
    </div>
  );
}
