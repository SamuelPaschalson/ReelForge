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
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const post = (path, body, method = "POST") =>
  json(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export async function refreshAuth() {
  try {
    const { user, google } = await json("/api/auth/me");
    state.user = user;
    state.google = !!google;
    state.workspace = user ? await json("/api/workspace").catch(() => null) : null;
  } catch {
    state.user = null;
    state.workspace = null;
  }
  emit();
  return state.user;
}

export async function refreshWorkspace() {
  if (!state.user) return null;
  state.workspace = await json("/api/workspace").catch(() => state.workspace);
  emit();
  return state.workspace;
}

export async function login(email, password) {
  const { user } = await post("/api/auth/login", { email, password });
  state.user = user;
  await refreshWorkspace();
  return user;
}

export async function signup(name, email, password) {
  const { user } = await post("/api/auth/signup", { name, email, password });
  state.user = user;
  await refreshWorkspace();
  return user;
}

export async function logout() {
  await post("/api/auth/logout").catch(() => {});
  state.user = null;
  state.workspace = null;
  emit();
}

export const authApi = {
  updateProfile: (name) => post("/api/auth/me", { name }, "PATCH").then(({ user }) => { state.user = user; emit(); return user; }),
  changePassword: (current, next) => post("/api/auth/password", { current, next }),
  logoutAll: () => post("/api/auth/logout-all").then(() => { state.user = null; emit(); }),
  deleteAccount: (confirm) => post("/api/auth/me", confirm, "DELETE").then(() => { state.user = null; emit(); }),
  admin: {
    stats: () => json("/api/admin/stats"),
    users: (q = "", page = 1) => json(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}`),
    updateUser: (id, patch) => post(`/api/admin/users/${id}`, patch, "PATCH"),
    settings: () => json("/api/admin/settings"),
    saveSettings: (patch) => post("/api/admin/settings", patch, "PUT"),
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
    isAdmin: s.user?.role === "superadmin" || s.user?.role === "staff",
    isSuperAdmin: s.user?.role === "superadmin",
  };
}
