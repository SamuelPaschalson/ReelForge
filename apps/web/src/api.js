// Thin API client. Vite proxies /api to the Express server (see vite.config.js).

export async function createProject({ file, url, aspect, captionStyle, model, n, caption, language, denoise, trimSilence }) {
  let res;
  if (file) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("aspect", aspect);
    fd.append("captionStyle", captionStyle);
    fd.append("model", model);
    fd.append("n", String(n));
    if (language) fd.append("language", language);
    fd.append("denoise", String(!!denoise));
    fd.append("trimSilence", String(!!trimSilence));
    if (caption) fd.append("caption", JSON.stringify(caption));
    res = await fetch("/api/projects", { method: "POST", body: fd });
  } else {
    res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, aspect, captionStyle, model, n, caption, language, denoise, trimSilence }),
    });
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || "Request failed");
  return res.json();
}

export async function getProject(id) {
  const res = await fetch(`/api/projects/${id}`);
  if (!res.ok) throw new Error("Could not load project");
  return res.json();
}

export async function deleteProject(id) {
  const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not delete project");
  return data;
}

export async function listProjects() {
  const res = await fetch("/api/projects");
  if (!res.ok) throw new Error("Could not load projects");
  return res.json();
}

// ---- Auth / accounts --------------------------------------------------------
async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

export async function me() {
  const res = await fetch("/api/auth/me");
  if (!res.ok) return { user: null, oauth: false };
  return res.json();
}
export const signup = (body) => postJson("/api/auth/signup", body);
export const login = (body) => postJson("/api/auth/login", body);
export const logout = () => fetch("/api/auth/logout", { method: "POST" });
export const setPlan = (plan) => postJson("/api/billing/plan", { plan });

export async function adminListUsers() {
  const res = await fetch("/api/admin/users");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not load users");
  return data;
}
export async function adminUpdateUser(id, field, value) {
  const res = await fetch(`/api/admin/users/${id}/${field}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [field]: value }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Update failed");
  return data;
}

// ---- Brand kits -------------------------------------------------------------
export async function listBrandKits() {
  const res = await fetch("/api/brand-kits");
  if (!res.ok) return [];
  return res.json();
}
export const createBrandKit = (name, config) => postJson("/api/brand-kits", { name, config });
export async function deleteBrandKit(id) {
  const res = await fetch(`/api/brand-kits/${id}`, { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Delete failed");
  return data;
}

// ---- Publishing / social accounts ------------------------------------------
export async function listPlatforms() {
  const res = await fetch("/api/social/platforms");
  if (!res.ok) return [];
  return res.json();
}
export async function listSocialAccounts() {
  const res = await fetch("/api/social/accounts");
  if (!res.ok) return [];
  return res.json();
}
export async function disconnectAccount(id) {
  const res = await fetch(`/api/social/accounts/${id}`, { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to disconnect");
  return data;
}
export const publishClip = (projectId, clipKey, body) =>
  postJson(`/api/projects/${projectId}/clips/${clipKey}/publish`, body);
export async function listPublishing() {
  const res = await fetch("/api/publishing");
  if (!res.ok) return [];
  return res.json();
}
export async function listAssets() {
  const res = await fetch("/api/assets");
  if (!res.ok) return [];
  return res.json();
}
