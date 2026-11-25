// People paste links without the scheme ("youtube.com/watch?v=…", "www.…").
// Accept those and send a proper https:// URL.
export function normalizeLink(raw) {
  const s = String(raw || "").trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s : /^[a-z][a-z0-9+.-]*:/i.test(s) ? null : `https://${s.replace(/^\/+/, "")}`;
  if (!withScheme) return null;
  try {
    const u = new URL(withScheme);
    return /\.[a-z]{2,}$/i.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
