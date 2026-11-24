// API client. Vite proxies /api to the Express server in dev (see vite.config.js);
// in production the API serves this app itself, so relative URLs always work.
import { useEffect, useRef, useState } from "react";

const TOKEN_KEY = "reelforge.apiToken";
// Storage can throw (privacy modes, blocked third-party storage in embeds):
// never let that crash rendering.
export const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
};
export const setToken = (t) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable: token lasts for this page only */ }
};

// Append ?token= for URLs the browser loads directly (<video>, <img>, EventSource, OAuth).
export function withToken(url) {
  const t = getToken();
  if (!t || !url) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(t)}`;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function call(path, { method = "GET", body, headers = {} } = {}) {
  const h = { ...headers };
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  if (body !== undefined) h["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError("Can't reach the ReelForge server. Is the API running?", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.dispatchEvent(new CustomEvent("reelforge:unauthorized", { detail: 401 }));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const newIdempotencyKey = () =>
  (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_.:-]/g, "");

// Create a project. Uses XHR for real upload progress; the idempotency key makes
// a retried submit return the same project instead of starting a second job.
export function createProject({ file, url, options, idempotencyKey, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/projects");
    const t = getToken();
    if (t) xhr.setRequestHeader("Authorization", `Bearer ${t}`);
    if (idempotencyKey) xhr.setRequestHeader("Idempotency-Key", idempotencyKey);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((100 * e.loaded) / e.total));
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || "{}"); } catch { /* ignore */ }
      if (xhr.status === 401) window.dispatchEvent(new CustomEvent("reelforge:unauthorized", { detail: 401 }));
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Network error. Check your connection and try again.", 0));
    xhr.onabort = () => reject(new ApiError("Upload canceled.", -1));
    signal?.addEventListener("abort", () => xhr.abort());

    if (file) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(options)) if (v != null) fd.append(k, String(v));
      fd.append("file", file); // last, so fields are parsed before the file streams
      xhr.send(fd);
    } else {
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.send(JSON.stringify({ url, ...options }));
    }
  });
}

export const api = {
  health: () => call("/api/health"),
  projects: () => call("/api/projects"),
  project: (id) => call(`/api/projects/${id}`),
  cancel: (id) => call(`/api/projects/${id}/cancel`, { method: "POST" }),
  retry: (id) => call(`/api/projects/${id}/retry`, { method: "POST" }),
  rerender: (id, options) => call(`/api/projects/${id}/rerender`, { method: "POST", body: options }),
  remove: (id) => call(`/api/projects/${id}`, { method: "DELETE" }),
  accounts: () => call("/api/accounts"),
  disconnect: (accountId) => call(`/api/accounts/${accountId}`, { method: "DELETE" }),
  publishJobs: (projectId) => call(`/api/publish${projectId ? `?projectId=${projectId}` : ""}`),
  publish: (body, idempotencyKey) =>
    call("/api/publish", { method: "POST", body, headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),
  cancelPublish: (jobId) => call(`/api/publish/${jobId}/cancel`, { method: "POST" }),
  retryPublish: (jobId) => call(`/api/publish/${jobId}/retry`, { method: "POST" }),
  connectUrl: (provider) => withToken(`/api/auth/${provider}/start`),
};

// Live stream hook: subscribes to an SSE endpoint, returns connection state.
// EventSource reconnects by itself; we only track whether we're live.
export function useEventStream(url, handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!url) return undefined;
    const es = new EventSource(withToken(url));
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    const names = Object.keys(ref.current);
    const listeners = names.map((name) => {
      const fn = (e) => {
        try { ref.current[name]?.(JSON.parse(e.data)); } catch { /* ignore malformed */ }
      };
      es.addEventListener(name, fn);
      return [name, fn];
    });
    return () => {
      listeners.forEach(([n, fn]) => es.removeEventListener(n, fn));
      es.close();
    };
  }, [url]);
  return live;
}

export function useHealth() {
  const [health, setHealth] = useState(null);
  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);
  return health;
}
