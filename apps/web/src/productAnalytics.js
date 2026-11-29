import { useEffect, useRef, useState } from "react";
import { hasConsent } from "./components/CookieConsent.jsx";

const VISITOR_KEY = "rf_analytics_visitor";
const CONSENT_EVENT = "reelforge:analytics-consent-changed";

function visitorId() {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch { return null; }
}

export function trackUsageEvent(name, label, path = window.location.hash.split("?")[0].slice(1) || "/") {
  if (!hasConsent("analytics")) return;
  const directPath = window.location.pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
  if (path === "/" && directPath !== "/" && directPath !== "/index") path = directPath;
  const hashQuery = window.location.hash.split("?")[1] || "";
  const query = new URLSearchParams(`${window.location.search.slice(1)}&${hashQuery}`);
  const body = {
    name, label, path: path.startsWith("/") ? path : `/${path}`,
    surface: window.desktopApi?.isDesktop ? "desktop" : "web",
    visitorId: visitorId(), source: query.get("utm_source") || "direct", campaign: query.get("utm_campaign") || "",
  };
  fetch("/api/analytics/event", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), keepalive: true, credentials: "same-origin",
  }).catch(() => {});
}

export function useUsageAnalytics(path) {
  const [revision, setRevision] = useState(0);
  const lastPage = useRef(null);
  useEffect(() => {
    const changed = () => setRevision((v) => v + 1);
    window.addEventListener(CONSENT_EVENT, changed);
    return () => window.removeEventListener(CONSENT_EVENT, changed);
  }, []);

  useEffect(() => {
    if (!hasConsent("analytics")) { lastPage.current = null; return undefined; }
    if (lastPage.current !== path) {
      trackUsageEvent("page_view", null, path);
      lastPage.current = path;
    }
    const onClick = (event) => {
      const target = event.target instanceof Element
        ? event.target.closest("a,button,[role='button'],input[type='checkbox'],input[type='radio']") : null;
      if (!target || target.closest("[role='dialog']")) return;
      const label = target.getAttribute("data-analytics") || null;
      trackUsageEvent(target.getAttribute("data-analytics-event") || "click", label, path);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [path, revision]);
}
