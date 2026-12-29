// Secrets at rest: AES-256-GCM (authenticated encryption).
//
// Key: TOKEN_ENCRYPTION_KEY (32 bytes, hex or base64). In production ALWAYS set
// it (and keep it out of the database backups' storage): anyone with the DB
// alone then sees only ciphertext. For local development a random key is
// generated once into data/.token.key (chmod 600).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { DATA_DIR } from "./paths.js";

const KEY_FILE = path.join(DATA_DIR, ".token.key");

function loadKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (raw) {
    const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (buf.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must decode to 32 bytes");
    return buf;
  }
  if (fs.existsSync(KEY_FILE)) return Buffer.from(fs.readFileSync(KEY_FILE, "utf-8").trim(), "hex");
  const key = crypto.randomBytes(32);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(KEY_FILE, key.toString("hex"), { mode: 0o600 });
  return key;
}

let KEY = null;
const key = () => (KEY ||= loadKey());

export function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(value), "utf-8"), cipher.final()]);
  return `v1.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}

export function decrypt(blob) {
  const [v, iv, tag, data] = String(blob).split(".");
  if (v !== "v1") throw new Error("unknown secret format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  const out = Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]);
  return JSON.parse(out.toString("utf-8"));
}

export const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

// Keyed HMAC-SHA256 with the server key, for signing short-lived tokens we hand
// to the client and verify when it comes back (e.g. price quotes). The key never
// leaves the server, so a client can't forge or alter a signed payload.
export const hmac = (value) =>
  crypto.createHmac("sha256", key()).update(typeof value === "string" ? value : JSON.stringify(value)).digest("base64url");

// ---- passwords: scrypt (memory-hard), per-user salt, constant-time compare ----
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${dk.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltB64, hashB64] = String(stored).split("$");
    if (algo !== "scrypt") return false;
    const expected = Buffer.from(hashB64, "base64");
    const dk = crypto.scryptSync(String(password), Buffer.from(saltB64, "base64"), expected.length,
      { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
    return crypto.timingSafeEqual(dk, expected);
  } catch {
    return false;
  }
}

// Burn equivalent time when the user doesn't exist (no user-enumeration by timing).
const DUMMY = hashPassword(randomToken(12));
export const verifyDummy = (password) => verifyPassword(password, DUMMY) && false;
