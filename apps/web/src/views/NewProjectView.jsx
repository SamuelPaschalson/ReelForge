import { useState } from "react";
import Uploader from "../components/Uploader.jsx";
import { CheckIcon } from "../components/Icons.jsx";
import { navigate } from "../router.js";

// Creating a project now lives inside the dashboard (no bounce to the landing
// page). On success we go straight to the new project's live view.
const TOOL_PRESETS = {
  clips: { projectMode: "clips" },
  parts: { projectMode: "parts" },
  split: { projectMode: "clips", reframe: "split" },
  captions: { projectMode: "clips", openEffects: true },
  translate: { projectMode: "clips", openEffects: true },
  sound: { projectMode: "clips", sfx: "subtle", openEffects: true },
};

export default function NewProjectView({ params }) {
  const tool = params?.get?.("tool");
  const url = params?.get?.("url");
  const [preset] = useState(() => (tool || url ? { ...(TOOL_PRESETS[tool] || {}), ...(url ? { url } : {}), _t: Date.now() } : null));
  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 max-w-2xl">
        <h1 className="page-title">New project</h1>
        <p className="mt-2 text-ink-500">
          Drop in a long video or paste a link. ReelForge finds the best moments, follows the
          speaker into vertical, adds captions, and gets everything ready to publish.
        </p>
      </div>
      <div className="mx-auto max-w-3xl">
        <div className="rounded-[1.9rem] bg-gradient-to-b from-clay/40 via-line to-line p-px shadow-[0_40px_80px_-40px_rgba(28,26,23,0.45)]">
          <div className="rounded-[1.85rem] bg-cream-50 p-2">
            {preset?.industry && (
              <p className="mx-3 mb-1 mt-2 flex items-center gap-2 text-xs font-medium text-clay-600">
                <CheckIcon width="13" height="13" /> Industry setup applied. Tweak anything below.
              </p>
            )}
            <Uploader onCreated={(id) => navigate(`/p/${id}`)} preset={preset} />
          </div>
        </div>
      </div>
    </div>
  );
}
