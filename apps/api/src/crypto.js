// AES-256-GCM encryption for OAuth tokens at rest (SPEC Section 8).
//
// The key comes from TOKEN_ENC_KEY (64 hex chars = 32 bytes), kept OUTSIDE the
// database. In development, if it's unset we derive a key from JWT_SECRET so
// things run — that is NOT acceptable for production; set TOKEN_ENC_KEY there.

import crypto from "node:crypto";

function getKey() {
  const hex = process.env.TOKEN_ENC_KEY;
  if (hex && /^[0-9a-fA-F]{64}$/.test(hex)) return Buffer.from(hex, "hex");
  return crypto.createHash("sha256").update(process.env.JWT_SECRET || "dev-insecure-secret").digest();
}

export function encrypt(text) {
  if (text == null) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const enc = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decrypt(b64) {
  if (b64 == null) return null;
  try {
    const buf = Buffer.from(b64, "base64");
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const d = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
