// Minimal HTTP layer for platform APIs, with error classification.
//
// PublishError.transient decides retry vs. fail: network failures, 408/429 and
// 5xx are retried with backoff; 4xx (bad token, policy rejection, invalid
// input) fail fast with the platform's own message, so the user sees *why*.

export class PublishError extends Error {
  constructor(message, { status = null, transient = false, body = null, code = null } = {}) {
    super(message);
    this.status = status;
    this.transient = transient;
    this.body = body;
    this.code = code;
  }
}

function platformMessage(body) {
  if (!body || typeof body !== "object") return null;
  return (
    body.error?.message ||             // Google / Meta
    body.error?.error_user_msg ||
    body.error_description ||          // OAuth
    (typeof body.error === "string" ? body.error : null) ||
    body.message ||
    null
  );
}

export async function request(url, {
  method = "GET", headers = {}, json, form, body, timeoutMs = 120_000, raw = false,
} = {}) {
  const h = { ...headers };
  let payload = body;
  if (json !== undefined) {
    h["Content-Type"] = "application/json; charset=UTF-8";
    payload = JSON.stringify(json);
  } else if (form !== undefined) {
    h["Content-Type"] = "application/x-www-form-urlencoded";
    payload = new URLSearchParams(form).toString();
  }

  let res;
  try {
    res = await fetch(url, { method, headers: h, body: payload, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new PublishError(`Network error calling ${new URL(url).host}: ${e.message}`, { transient: true });
  }
  if (raw) return res;

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  // TikTok wraps errors in a 200 with error.code != "ok".
  const ttErr = data?.error && typeof data.error === "object" && data.error.code && data.error.code !== "ok";
  if (!res.ok || ttErr) {
    const status = res.status;
    const metaTransient = data?.error?.is_transient === true || [1, 2, 4, 17, 341].includes(data?.error?.code);
    const ttTransient = ["rate_limit_exceeded", "internal_error"].includes(data?.error?.code);
    const transient = status === 408 || status === 429 || status >= 500 || metaTransient || ttTransient;
    const msg = platformMessage(data) || `HTTP ${status}`;
    const err = new PublishError(msg, { status, transient, body: data, code: data?.error?.code ?? null });
    err.subcode = data?.error?.error_subcode ?? null;
    throw err;
  }
  return { data, res };
}
