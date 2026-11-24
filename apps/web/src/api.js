// Thin API client. Vite proxies /api to the Express server (see vite.config.js).

export async function createProject({ file, url, aspect, captionStyle, model, n }) {
  let res;
  if (file) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("aspect", aspect);
    fd.append("captionStyle", captionStyle);
    fd.append("model", model);
    fd.append("n", String(n));
    res = await fetch("/api/projects", { method: "POST", body: fd });
  } else {
    res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, aspect, captionStyle, model, n }),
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
