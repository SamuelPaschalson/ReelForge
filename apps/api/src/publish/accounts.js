// Connected social accounts. OAuth tokens are encrypted at rest (AES-256-GCM)
// and never leave the server: the API only ever returns account metadata.
//
// Key: TOKEN_ENCRYPTION_KEY (32 bytes, hex or base64) if set; otherwise a random
// key is generated once into data/.token.key (chmod 600). Back up that file
// together with data/accounts.json, or connected accounts must be re-linked.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { config } from "../config.js";
import { DATA_DIR } from "../paths.js";
import { readJson, writeJsonAtomic } from "../fsutil.js";

const FILE = path.join(DATA_DIR, "accounts.json");
const KEY_FILE = path.join(DATA_DIR, ".token.key");

function loadKey() {
  const raw = config.publish.tokenKey;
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

export function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), "utf-8"), cipher.final()]);
  return `v1.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}

export function decrypt(blob) {
  const [v, iv, tag, data] = String(blob).split(".");
  if (v !== "v1") throw new Error("unknown token format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  const out = Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]);
  return JSON.parse(out.toString("utf-8"));
}

class AccountStore {
  constructor() {
    this.accounts = readJson(FILE, { accounts: [] }).accounts || [];
  }

  save() {
    writeJsonAtomic(FILE, { accounts: this.accounts });
  }

  // Public view: no secrets.
  view(a) {
    return {
      id: a.id, platform: a.platform, name: a.name, handle: a.handle || null,
      avatar: a.avatar || null, createdAt: a.createdAt, updatedAt: a.updatedAt,
      status: a.status || "ok", statusMessage: a.statusMessage || null,
      capabilities: a.capabilities || {},
    };
  }

  list() {
    return this.accounts.map((a) => this.view(a));
  }

  get(id) {
    return this.accounts.find((a) => a.id === id) || null;
  }

  // Re-connecting the same remote account updates it in place (idempotent).
  upsert({ platform, externalId, name, handle, avatar, tokens, meta = {}, capabilities = {} }) {
    const now = Date.now();
    let a = this.accounts.find((x) => x.platform === platform && x.externalId === externalId);
    if (!a) {
      a = { id: `${platform}_${crypto.randomBytes(6).toString("hex")}`, platform, externalId, createdAt: now };
      this.accounts.push(a);
    }
    Object.assign(a, { name, handle, avatar, meta, capabilities, updatedAt: now, status: "ok", statusMessage: null });
    a.tokens = encrypt(tokens);
    this.save();
    return a;
  }

  tokens(a) {
    return decrypt(a.tokens);
  }

  setTokens(a, tokens) {
    a.tokens = encrypt(tokens);
    a.updatedAt = Date.now();
    this.save();
  }

  setStatus(a, status, statusMessage = null) {
    a.status = status;
    a.statusMessage = statusMessage;
    this.save();
  }

  remove(id) {
    const before = this.accounts.length;
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.accounts.length !== before) this.save();
    return this.accounts.length !== before;
  }
}

export const accounts = new AccountStore();
