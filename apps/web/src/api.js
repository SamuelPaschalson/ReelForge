import { humanHeaders } from "./components/HumanCheck.jsx";
// API client. Vite proxies /api to the Express server in dev (see vite.config.js);
// in production the API serves this app itself, so relative URLs always work.
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./auth.js";

// Auth is an HttpOnly session cookie the browser sends automatically (same
// origin). withToken() is kept as a no-op so URL call sites stay unchanged.
export const withToken = (url) => url;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function call(path, { method = "GET", body, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError("Can't reach the RinDrow server. Is the API running?", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.dispatchEvent(new CustomEvent("reelforge:unauthorized", { detail: 401 }));
  if (!res.ok) {
    const err = new ApiError(data.error || `Request failed (${res.status})`, res.status);
    err.code = data.code;
    throw err;
  }
  return data;
}

export const newIdempotencyKey = () =>
  (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_.:-]/g, "");

// Create a project. Uses XHR for real upload progress; the idempotency key makes
// a retried submit return the same project instead of starting a second job.
export function createProject({ file, url, options, idempotencyKey, onProgress, signal }) {
  // Desktop app: process the file where it is instead of uploading a copy.
  const localPath = file && window.desktopApi?.getPathForFile ? window.desktopApi.getPathForFile(file) : null;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/projects");
    if (idempotencyKey) xhr.setRequestHeader("Idempotency-Key", idempotencyKey);
    for (const [k, v] of Object.entries(humanHeaders())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((100 * e.loaded) / e.total));
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || "{}"); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      const err = new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status);
      err.code = data.code;
      reject(err);
    };
    xhr.onerror = () => reject(new ApiError("Network error. Check your connection and try again.", 0));
    xhr.onabort = () => reject(new ApiError("Upload canceled.", -1));
    signal?.addEventListener("abort", () => xhr.abort());

    if (localPath && window.desktopApi?.isDesktop) {
      onProgress?.(100);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.send(JSON.stringify({ localPath, ...options }));
    } else if (file) {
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
  quote: (body) => call("/api/quote", { method: "POST", body }),
  cancel: (id) => call(`/api/projects/${id}/cancel`, { method: "POST" }),
  retry: (id) => call(`/api/projects/${id}/retry`, { method: "POST" }),
  remakes: () => call("/api/remakes"),
  music: () => call("/api/music"),
  addMusic: async (file, { title, mood, credit }) => {
    const fd = new FormData();
    fd.append("title", title); fd.append("mood", mood); fd.append("credit", credit || "");
    fd.append("file", file);
    let res;
    try { res = await fetch("/api/admin/music", { method: "POST", body: fd }); } catch { throw new ApiError("Can't reach the RinDrow server.", 0); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || `Upload failed (${res.status})`, res.status);
    return data;
  },
  deleteMusic: (id) => call(`/api/admin/music/${encodeURIComponent(id)}`, { method: "DELETE" }),
  studio: (id) => call(`/api/projects/${id}/recap/studio`),
  saveStudio: (id, body) => call(`/api/projects/${id}/recap/studio`, { method: "POST", body }),
  lane: () => call("/api/lane"),
  saveLane: (body) => call("/api/lane", { method: "PUT", body }),
  trends: (all = false) => call(`/api/trends${all ? "?all=1" : ""}`),
  deleteRemake: (id) => call(`/api/remakes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  styleClone: (url, opts = {}) => call("/api/style-clone", { method: "POST", body: { url, ...opts } }),
  rerender: (id, options) => call(`/api/projects/${id}/rerender`, { method: "POST", body: options }),
  clipEditor: (id, clipId) => call(`/api/projects/${id}/clips/${clipId}/editor`),
  editClip: (id, clipId, body) => call(`/api/projects/${id}/clips/${clipId}/edit`, { method: "POST", body }),
  more: (id, n) => call(`/api/projects/${id}/more`, { method: "POST", body: n ? { n } : {} }),
  aiCopy: (id, clipId, body) => call(`/api/projects/${id}/clips/${clipId}/ai-copy`, { method: "POST", body }),
  translate: (id, lang, clipId) => call(`/api/projects/${id}/translate`, { method: "POST", body: { lang, clipId } }),
  remove: (id) => call(`/api/projects/${id}`, { method: "DELETE" }),
  invite: () => call("/api/invite"),
  explainers: () => call("/api/explainers"),
  explainer: (id) => call(`/api/explainers/${id}`),
  createExplainer: (body) => call("/api/explainers", { method: "POST", body }),
  explainerTopic: (id) => call(`/api/explainers/${id}/topic`),
  cancelExplainer: (id) => call(`/api/explainers/${id}/cancel`, { method: "POST" }),
  deleteExplainer: (id) => call(`/api/explainers/${id}`, { method: "DELETE" }),
  accounts: () => call("/api/accounts"),
  disconnect: (accountId) => call(`/api/accounts/${accountId}`, { method: "DELETE" }),
  publishJobs: (projectId) => call(`/api/publish${projectId ? `?projectId=${projectId}` : ""}`),
  publish: (body, idempotencyKey) =>
    call("/api/publish", { method: "POST", body, headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),
  cancelPublish: (jobId) => call(`/api/publish/${jobId}/cancel`, { method: "POST" }),
  retryPublish: (jobId) => call(`/api/publish/${jobId}/retry`, { method: "POST" }),
  setClaim: (jobId, body) => call(`/api/publish/${jobId}/claim`, { method: "POST", body }),
  seriesPreview: (body) => call("/api/publish/series/preview", { method: "POST", body }),
  scheduleSeries: (body) => call("/api/publish/series", { method: "POST", body }),
  cancelSeries: (id) => call(`/api/publish/series/${id}/cancel`, { method: "POST" }),
  setCoverFrame: (projectId, clipId, t) => call(`/api/projects/${projectId}/clips/${clipId}/cover`, { method: "POST", body: { t } }),
  thumbs: (projectId, clipId) => call(`/api/projects/${projectId}/clips/${clipId}/thumbs`),
  makeThumbs: (projectId, clipId, texts) => call(`/api/projects/${projectId}/clips/${clipId}/thumbs`, { method: "POST", body: { texts } }),
  useThumb: (projectId, clipId, n) => call(`/api/projects/${projectId}/clips/${clipId}/thumbs/${n}/use`, { method: "POST" }),
  removeCover: (projectId, clipId) => call(`/api/projects/${projectId}/clips/${clipId}/cover`, { method: "DELETE" }),
  uploadCover: async (projectId, clipId, file) => {
    const fd = new FormData();
    fd.append("file", file);
    let res;
    try { res = await fetch(`/api/projects/${projectId}/clips/${clipId}/cover`, { method: "POST", body: fd }); } catch { throw new ApiError("Can't reach the RinDrow server.", 0); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || `Upload failed (${res.status})`, res.status);
    return data;
  },
  uploadStoryMedia: async (file) => {
    const fd = new FormData();
    fd.append("file", file);
    let res;
    try { res = await fetch("/api/story-media", { method: "POST", body: fd }); } catch { throw new ApiError("Can't reach the RinDrow server.", 0); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || `Upload failed (${res.status})`, res.status);
    return data;
  },
  results: (tz) => call(`/api/results?tz=${encodeURIComponent(tz)}`),
  refreshResults: () => call("/api/results/refresh", { method: "POST" }),
  autopilots: () => call("/api/autopilots"),
  createAutopilot: (body) => call("/api/autopilots", { method: "POST", body }),
  updateAutopilot: (id, body) => call(`/api/autopilots/${id}`, { method: "PATCH", body }),
  checkAutopilot: (id) => call(`/api/autopilots/${id}/check`, { method: "POST" }),
  deleteAutopilot: (id) => call(`/api/autopilots/${id}`, { method: "DELETE" }),
  // Generation series: a topic list on a schedule, each slot a new Story video.
  genSeries: () => call("/api/gen-series"),
  createGenSeries: (body) => call("/api/gen-series", { method: "POST", body }),
  updateGenSeries: (id, body) => call(`/api/gen-series/${id}`, { method: "PATCH", body }),
  reviewGenSeries: (id, runId, approve) => call(`/api/gen-series/${id}/runs/${runId}/approve`, { method: "POST", body: { approve } }),
  deleteGenSeries: (id) => call(`/api/gen-series/${id}`, { method: "DELETE" }),
  fairUse: (id) => call(`/api/projects/${id}/fair-use`),
  dub: (id, language, voice) => call(`/api/projects/${id}/dub`, { method: "POST", body: { language, voice } }),
  connectUrl: (provider) => withToken(`/api/auth/${provider}/start`),
  brandKits: () => call("/api/brand-kits"),
  createKit: (name, config) => call("/api/brand-kits", { method: "POST", body: { name, config } }),
  updateKit: (id, patch) => call(`/api/brand-kits/${id}`, { method: "PATCH", body: patch }),
  deleteKit: (id) => call(`/api/brand-kits/${id}`, { method: "DELETE" }),
  analytics: (days = 30) => call(`/api/analytics?days=${days}`),
  billing: () => call("/api/billing"),
  checkout: (plan) => call("/api/billing/checkout", { method: "POST", body: { plan } }),
  billingPortal: () => call("/api/billing/portal", { method: "POST" }),
};

// ---------------------------------------------------------------- live updates
// ONE EventSource per browser tab, shared by every component (browsers allow
// only ~6 connections per site; one stream per component starved normal
// requests and left pages spinning). Background tabs release the connection
// after a short grace period and resync when they become visible again.
const EVENTS = ["project", "detail", "removed", "publish"];
const HIDDEN_GRACE_MS = 20_000;
const hub = { es: null, url: null, live: false, subs: new Set(), liveListeners: new Set(), hideTimer: null };

function setLive(v) {
  hub.live = v;
  hub.liveListeners.forEach((fn) => fn(v));
}

function desiredUrl() {
  let project = null;
  hub.subs.forEach((s) => { if (s.project) project = s.project; });
  return withToken(project ? `/api/events?project=${project}` : "/api/events");
}

function disconnect() {
  if (hub.es) hub.es.close();
  hub.es = null;
  hub.url = null;
  setLive(false);
}

function connect() {
  if (!hub.subs.size || (typeof document !== "undefined" && document.hidden)) return disconnect();
  const url = desiredUrl();
  if (hub.es && hub.url === url) return undefined;
  disconnect();
  const es = new EventSource(url);
  hub.es = es;
  hub.url = url;
  es.onopen = () => {
    setLive(true);
    hub.subs.forEach((s) => s.onOpen.current?.()); // resync anything missed while offline
  };
  es.onerror = () => setLive(false); // EventSource retries on its own
  EVENTS.forEach((name) =>
    es.addEventListener(name, (e) => {
      let data;
      try { data = JSON.parse(e.data); } catch { return; }
      hub.subs.forEach((s) => s.handlers.current[name]?.(data));
    }),
  );
  return undefined;
}

if (typeof window !== "undefined") {
  // Guest -> account (or logout): the stream must re-authenticate.
  window.addEventListener("reelforge:auth-changed", () => {
    disconnect();
    connect();
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    clearTimeout(hub.hideTimer);
    if (document.hidden) hub.hideTimer = setTimeout(disconnect, HIDDEN_GRACE_MS);
    else connect();
  });
}

// handlers: { project, detail, removed, publish } -> fn(data)
// options.project: also stream this project's full view as "detail" events
// options.onOpen:  called on every (re)connect, e.g. to refetch a list
export function useLiveEvents(handlers, { project = null, onOpen } = {}) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const [live, setLiveState] = useState(hub.live);
  useEffect(() => {
    const sub = { project, handlers: handlersRef, onOpen: openRef };
    hub.subs.add(sub);
    hub.liveListeners.add(setLiveState);
    connect();
    return () => {
      hub.subs.delete(sub);
      hub.liveListeners.delete(setLiveState);
      connect(); // reconnect with the remaining subscribers' needs (or close)
    };
  }, [project]);
  return live;
}

// Workspace capabilities for the signed-in user (limits, AI, platforms).
export function useHealth() {
  return useAuth().workspace;
}
