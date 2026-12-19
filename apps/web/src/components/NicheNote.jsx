import { useState } from "react";
import { InfoIcon, XIcon } from "./Icons.jsx";
import { fitsLane, useLane } from "../lane.js";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";

// A gentle note when a video doesn't look like the user's saved niche. Never blocks anything.
export default function NicheNote({ text, dismissKey = null, className = "" }) {
  const { user } = useAuth();
  const lane = useLane(!!user);
  const [hidden, setHidden] = useState(() => !!(dismissKey && localStorage.getItem(`rf_niche_ok_${dismissKey}`)));
  if (!user || hidden || fitsLane(text, lane) !== false) return null;
  const dismiss = () => {
    if (dismissKey) localStorage.setItem(`rf_niche_ok_${dismissKey}`, "1");
    setHidden(true);
  };
  return (
    <p className={`flex items-start gap-2 rounded-xl bg-cream-100 px-3 py-2 text-xs text-ink-600 ${className}`}>
      <InfoIcon width="14" height="14" className="mt-px shrink-0 text-clay" />
      <span className="min-w-0 flex-1">
        This doesn't look like your niche ({lane.lane}). Channels grow faster when every video fits one niche.{" "}
        <button type="button" onClick={() => navigate("/trends")} className="font-bold text-clay-600 hover:underline">Change niche</button>
      </span>
      <button type="button" onClick={dismiss} aria-label="It fits, hide this" title="It fits, hide this" className="shrink-0 cursor-pointer text-ink-400 hover:text-ink">
        <XIcon width="13" height="13" />
      </button>
    </p>
  );
}
