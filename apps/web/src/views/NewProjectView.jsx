import { useState } from "react";
import Uploader from "../components/Uploader.jsx";
import { CheckIcon } from "../components/Icons.jsx";
import { navigate } from "../router.js";

// Creating a project now lives inside the dashboard (no bounce to the landing
// page). On success we go straight to the new project's live view.
const TOOL_PRESETS = {
  clips: { projectMode: "clips" },
  parts: { projectMode: "parts" },
  recap: { projectMode: "recap" },
  split: { projectMode: "clips", reframe: "split" },
  captions: { projectMode: "clips", openEffects: true },
  translate: { projectMode: "clips", openEffects: true },
  sound: { projectMode: "clips", sfx: "subtle", openEffects: true },
};

export default function NewProjectView({ params }) {
  const tool = params?.get?.("tool");
  const url = params?.get?.("url");
  const [twoCol, setTwoCol] = useState(false);
  const [preset] = useState(() => {
    if (tool === "look") { // "Make a project with this look" from Remake a style
      let look = null;
      try { look = JSON.parse(sessionStorage.getItem("rf_style_preset") || "null"); } catch { look = null; }
      sessionStorage.removeItem("rf_style_preset");
      if (look) return { projectMode: "clips", openEffects: true, ...look, look: true, _t: Date.now() };
    }
    return tool || url ? { ...(TOOL_PRESETS[tool] || {}), ...(url ? { url } : {}), _t: Date.now() } : null;
  });
  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 max-w-2xl">
        <h1 className="page-title">New project</h1>
        <p className="mt-2 text-ink-500">
          Drop in a long video or paste a link. RinDrow finds the best moments, follows the
          speaker into vertical, adds captions, and gets everything ready to publish. Or turn a
          film or episode into a narrated movie recap.
        </p>
      </div>
      <div className={`mx-auto transition-[max-width] duration-300 ${twoCol ? "max-w-3xl xl:max-w-[1360px]" : "max-w-3xl"}`}>
        <div className="rounded-[1.9rem] border border-line bg-paper p-px shadow-soft">
          <div className="rounded-[1.85rem] bg-cream-50 p-2">
            {preset?.look && (
              <p className="mx-3 mb-1 mt-2 flex items-center gap-2 text-xs font-medium text-clay-600">
                <CheckIcon width="13" height="13" /> The look from your breakdown is applied: captions, format, pace{preset.broll && preset.broll !== "off" ? " and B-roll" : ""}. Add your video.
              </p>
            )}
            {preset?.industry && (
              <p className="mx-3 mb-1 mt-2 flex items-center gap-2 text-xs font-medium text-clay-600">
                <CheckIcon width="13" height="13" /> Industry setup applied. Tweak anything below.
              </p>
            )}
            <Uploader onCreated={(id) => navigate(`/p/${id}`)} preset={preset} wide onLayout={setTwoCol} />
          </div>
        </div>
      </div>
    </div>
  );
}
