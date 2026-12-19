import { useEffect, useState } from "react";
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
      // read only: React may run this twice in development, so it is cleared after mounting
      try { look = JSON.parse(sessionStorage.getItem("rf_style_preset") || "null"); } catch { look = null; }
      if (look) return { projectMode: "clips", openEffects: true, ...look, look: true, _t: Date.now() };
    }
    if (tool === "take") { // "Make my take" from Trends
      let take = null;
      try { take = JSON.parse(sessionStorage.getItem("rf_take_preset") || "null"); } catch { take = null; }
      if (take?.storyTopic) return { projectMode: "story", storyTopic: take.storyTopic, storyStyle: take.storyStyle, storyMinutes: take.storyMinutes, takeOf: take.takeOf || "", take: true, _t: Date.now() };
    }
    return tool || url ? { ...(TOOL_PRESETS[tool] || {}), ...(url ? { url } : {}), _t: Date.now() } : null;
  });
  useEffect(() => {
    if (preset?.look) sessionStorage.removeItem("rf_style_preset");
    if (preset?.take) sessionStorage.removeItem("rf_take_preset");
  }, [preset]);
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
      <div className={`transition-[max-width] duration-300 ${twoCol ? "max-w-3xl xl:max-w-[1360px]" : "max-w-[1180px]"}`}>
        {preset?.look && (
          <p className="mb-3 flex w-fit items-center gap-2 rounded-full bg-clay-100/60 px-3 py-1.5 text-xs font-medium text-clay-600">
            <CheckIcon width="13" height="13" /> The look from your breakdown is applied. Now add your video below.
          </p>
        )}
        {preset?.take && (
          <p className="mb-3 flex w-fit max-w-full items-center gap-2 rounded-full bg-clay-100/60 px-3 py-1.5 text-xs font-medium text-clay-600">
            <CheckIcon width="13" height="13" className="shrink-0" /> <span className="truncate">Your take{preset.takeOf ? ` on "${preset.takeOf}"` : ""} is written below as a story video. Edit the topic, then create.</span>
          </p>
        )}
        {preset?.industry && (
          <p className="mb-3 flex w-fit items-center gap-2 rounded-full bg-clay-100/60 px-3 py-1.5 text-xs font-medium text-clay-600">
            <CheckIcon width="13" height="13" /> Industry setup applied. Tweak anything below.
          </p>
        )}
        <Uploader onCreated={(id) => navigate(`/p/${id}`)} preset={preset} wide onLayout={setTwoCol} />
      </div>
    </div>
  );
}
