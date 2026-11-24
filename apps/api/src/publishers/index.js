// Publisher registry. Each adapter exposes { id, label, scopes, configured(), publish() }.
import youtube from "./youtube.js";
import { tiktok, instagram, facebook } from "./stubs.js";

export const PUBLISHERS = { youtube, tiktok, instagram, facebook };

export const getPublisher = (id) => PUBLISHERS[id] || null;

// What the UI shows in "Connected accounts": which platforms exist and whether
// their app credentials are configured on the server.
export const platformStatus = () =>
  Object.values(PUBLISHERS).map((p) => ({ id: p.id, label: p.label, configured: p.configured() }));
