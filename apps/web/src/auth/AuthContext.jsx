import { createContext, useContext, useEffect, useState } from "react";
import * as api from "../api.js";

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [oauth, setOauth] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api
      .me()
      .then(({ user, oauth }) => { setUser(user); setOauth(!!oauth); })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const value = {
    user,
    oauth,
    ready,
    isStaff: user && (user.role === "staff" || user.role === "superadmin"),
    async login(body) { const { user } = await api.login(body); setUser(user); return user; },
    async signup(body) { const { user } = await api.signup(body); setUser(user); return user; },
    async logout() { await api.logout(); setUser(null); },
    async changePlan(plan) { const { user } = await api.setPlan(plan); setUser(user); return user; },
  };

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
