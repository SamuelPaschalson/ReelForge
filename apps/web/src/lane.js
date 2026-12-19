// The user's niche (lane), loaded once per page load, and a simple word check for
// whether a video fits it. No AI: shared word stems between the niche and the title.
import { useEffect, useState } from "react";
import { api } from "./api.js";

let cached = null;
let pending = null;
const listeners = new Set();

export function setLaneCache(lane) {
  cached = lane;
  listeners.forEach((fn) => fn(lane));
}

export function useLane(enabled = true) {
  const [lane, setLane] = useState(cached);
  useEffect(() => {
    if (!enabled) return undefined;
    listeners.add(setLane);
    if (!cached && !pending) {
      pending = api.lane().then(setLaneCache).catch(() => setLaneCache({ lane: "", keywords: "", region: "" })).finally(() => { pending = null; });
    }
    return () => listeners.delete(setLane);
  }, [enabled]);
  return lane;
}

export { fitsLane } from "./laneMatch.js";
