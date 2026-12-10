import { humanHeaders } from "./components/HumanCheck.jsx";
// Client-side session state. The session itself lives in an HttpOnly cookie
// the browser sends automatically; this store just mirrors "who am I".
import { useEffect, useState } from "react";

const state = { user: undefined, google: false, workspace: null }; // undefined = still loading
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({ ...state }));

async function json(path, init) {
  const res = await fetch(path, { credentials: "same-origin", ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // An account route that doesn't exist means the API server is an older
    // build (or not this project's). Say so instead of a bare "Not found".
    const stale = res.status === 404 && path.startsWith("/api/auth/");
    const msg = stale
      ? (import.meta.env.DEV
        ? "Sign-in isn't available on the running API server. Restart it from apps/api with npm run dev, then try again."
        : "Sign-in is temporarily unavailable. Please try again in a moment.")
      : data.error || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

const post = (path, body, method = "POST") =>
  json(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

// Guests (no account) get a workspace too: they can try the product.
export async function refreshAuth() {
  try {
    const { user, google } = await json("/api/auth/me");
    state.user = user;
    state.google = !!google;
  } catch {
    state.user = null;
  }
  state.workspace = await json("/api/workspace").catch(() => null);
  emit();
  return state.user;
}

export async function refreshWorkspace() {
  state.workspace = await json("/api/workspace").catch(() => state.workspace);
  emit();
  return state.workspace;
}

// Signing in changes who owns the live stream (guest -> account).
const afterAuthChange = () => window.dispatchEvent(new Event("reelforge:auth-changed"));

// ---- "create an account to continue" -------------------------------------
// Any feature that needs an account calls requireAccount(reason). If the
// visitor is signed in it resolves immediately; otherwise the sign-up modal
// opens and the promise resolves once they've signed up / logged in (their
// guest projects come with them), or rejects if they close it.
const gate = { pending: null, reason: null, listeners: new Set() };
const emitGate = () => gate.listeners.forEach((fn) => fn(gate.reason));

export function requireAccount(reason = "Create a free account to continue.") {
  if (state.user) return Promise.resolve(state.user);
  if (gate.pending) gate.pending.reject(new Error("superseded"));
  return new Promise((resolve, reject) => {
    gate.pending = { resolve, reject };
    gate.reason = reason;
    emitGate();
  });
}

export function closeGate(user) {
  const p = gate.pending;
  gate.pending = null;
  gate.reason = null;
  emitGate();
  if (!p) return;
  if (user) p.resolve(user);
  else p.reject(new Error("cancelled"));
}

export function useGate() {
  const [reason, setReason] = useState(gate.reason);
  useEffect(() => {
    gate.listeners.add(setReason);
    return () => gate.listeners.delete(setReason);
  }, []);
  return reason;
}

export async function login(email, password) {
  const { user } = await post("/api/auth/login", { email, password });
  state.user = user;
  await refreshWorkspace();
  afterAuthChange();
  return user;
}

export async function signup(name, email, password) {
  const { user } = await json("/api/auth/signup", {
    method: "POST", headers: { "Content-Type": "application/json", ...humanHeaders() },
    body: JSON.stringify({ name, email, password }),
  });
  state.user = user;
  await refreshWorkspace();
  afterAuthChange();
  return user;
}

export async function logout() {
  if (window.desktopApi?.isDesktop) await window.desktopApi.signOut().catch(() => {});
  else await post("/api/auth/logout").catch(() => {});
  state.user = null;
  await refreshWorkspace();
  afterAuthChange();
}

export const authApi = {
  updateProfile: (name) => post("/api/auth/me", { name }, "PATCH").then(({ user }) => { state.user = user; emit(); return user; }),
  aiKeys: () => json("/api/account/ai-keys"),
  voices: () => json("/api/account/voices"),
  tokens: () => json("/api/account/tokens"),
  createToken: (name) => post("/api/account/tokens", { name }),
  revokeToken: (id) => post(`/api/account/tokens/${encodeURIComponent(id)}`, undefined, "DELETE"),
  saveAiKeys: async (body) => { const result = await post("/api/account/ai-keys", body, "PUT"); await refreshWorkspace(); return result; },
  changePassword: (current, next) => post("/api/auth/password", { current, next }),
  logoutAll: () => post("/api/auth/logout-all").then(() => { state.user = null; emit(); }),
  deleteAccount: (confirm) => post("/api/auth/me", confirm, "DELETE").then(() => { state.user = null; emit(); }),
  admin: {
    stats: () => json("/api/admin/stats"),
    analytics: (days = 30) => json(`/api/admin/analytics?days=${days}`),
    waitlist: ({ q = "", status = "all", page = 1 } = {}) => json(`/api/admin/waitlist?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}&page=${page}`),
    updateWaitlist: (id, body) => post(`/api/admin/waitlist/${id}`, body, "PATCH"),
    deleteWaitlist: (id) => post(`/api/admin/waitlist/${id}`, undefined, "DELETE"),
    users: (q = "", page = 1) => json(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}`),
    updateUser: (id, patch) => post(`/api/admin/users/${id}`, patch, "PATCH"),
    settings: () => json("/api/admin/settings"),
    saveSettings: (patch) => post("/api/admin/settings", patch, "PUT"),
    partners: () => json("/api/admin/partners"),
    createPartner: (body) => post("/api/admin/partners", body),
    updatePartner: (id, body) => post(`/api/admin/partners/${id}`, body, "PATCH"),
    partnerEvents: (id) => json(`/api/admin/partners/${id}/events`),
  },
};

export function useAuth() {
  const [s, setS] = useState({ ...state });
  useEffect(() => {
    listeners.add(setS);
    if (state.user === undefined) refreshAuth();
    return () => listeners.delete(setS);
  }, []);
  return {
    user: s.user,
    loading: s.user === undefined,
    google: s.google,
    workspace: s.workspace,
    isGuest: s.user === null,
    isAdmin: s.user?.role === "superadmin" || s.user?.role === "staff",
    isSuperAdmin: s.user?.role === "superadmin",
  };
}

// Download that needs an account: guests are asked to sign up first, then the
// download starts automatically (their project is now in their account).
export async function gatedDownload(url, reason = "Create a free account to download your clip") {
  try {
    await requireAccount(reason);
  } catch {
    return false;
  }
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
