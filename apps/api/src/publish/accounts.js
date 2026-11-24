// Connected social accounts (YouTube channels, TikTok, IG, FB Pages), per user.
//
// Stored in MySQL `social_accounts`; OAuth tokens are AES-256-GCM encrypted
// (crypto.js) and never leave the server. The API only returns metadata.
// A write-through in-memory cache serves the publish worker's hot path.
import crypto from "node:crypto";

import { q } from "../db.js";
import { decrypt, encrypt } from "../crypto.js";

const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v || {});

function rowToAccount(r) {
  return {
    id: r.id,
    ownerId: r.owner_id,
    platform: r.platform,
    externalId: r.external_id,
    name: r.name,
    handle: r.handle,
    avatar: r.avatar,
    meta: parse(r.meta),
    capabilities: parse(r.capabilities),
    tokens: r.tokens_enc,
    status: r.status,
    statusMessage: r.status_message,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

class AccountStore {
  constructor() {
    this.byId = new Map();
  }

  async load() {
    this.byId.clear();
    for (const r of await q(`SELECT * FROM social_accounts`)) this.byId.set(r.id, rowToAccount(r));
    return this.byId.size;
  }

  view(a) {
    return {
      id: a.id, platform: a.platform, name: a.name, handle: a.handle || null,
      avatar: a.avatar || null, createdAt: a.createdAt, updatedAt: a.updatedAt,
      status: a.status || "ok", statusMessage: a.statusMessage || null,
      capabilities: a.capabilities || {},
    };
  }

  list(ownerId) {
    return [...this.byId.values()].filter((a) => a.ownerId === ownerId).sort((a, b) => a.createdAt - b.createdAt).map((a) => this.view(a));
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  getOwned(id, ownerId) {
    const a = this.byId.get(id);
    return a && a.ownerId === ownerId ? a : null;
  }

  // Re-connecting the same remote account updates it in place (idempotent).
  async upsert(ownerId, { platform, externalId, name, handle, avatar, tokens, meta = {}, capabilities = {} }) {
    const now = Date.now();
    let a = [...this.byId.values()].find((x) => x.ownerId === ownerId && x.platform === platform && x.externalId === String(externalId));
    if (!a) {
      a = {
        id: `${platform}_${crypto.randomBytes(9).toString("base64url")}`,
        ownerId, platform, externalId: String(externalId), createdAt: now,
      };
    }
    Object.assign(a, {
      name: String(name || platform).slice(0, 255), handle: handle || null, avatar: avatar || null,
      meta, capabilities, tokens: encrypt(tokens), status: "ok", statusMessage: null, updatedAt: now,
    });
    await q(
      `INSERT INTO social_accounts (id, owner_id, platform, external_id, name, handle, avatar, meta, capabilities, tokens_enc, status, status_message, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), handle=VALUES(handle), avatar=VALUES(avatar), meta=VALUES(meta),
         capabilities=VALUES(capabilities), tokens_enc=VALUES(tokens_enc), status='ok', status_message=NULL, updated_at=VALUES(updated_at)`,
      [a.id, ownerId, platform, a.externalId, a.name, a.handle, a.avatar, JSON.stringify(meta), JSON.stringify(capabilities),
        a.tokens, "ok", null, a.createdAt, now],
    );
    this.byId.set(a.id, a);
    return a;
  }

  tokens(a) {
    return decrypt(a.tokens);
  }

  async setTokens(a, tokens) {
    a.tokens = encrypt(tokens);
    a.updatedAt = Date.now();
    await q(`UPDATE social_accounts SET tokens_enc = ?, updated_at = ? WHERE id = ?`, [a.tokens, a.updatedAt, a.id]);
  }

  async setStatus(a, status, statusMessage = null) {
    a.status = status;
    a.statusMessage = statusMessage;
    await q(`UPDATE social_accounts SET status = ?, status_message = ?, updated_at = ? WHERE id = ?`,
      [status, statusMessage ? String(statusMessage).slice(0, 1000) : null, Date.now(), a.id]);
  }

  async remove(id, ownerId) {
    const a = this.getOwned(id, ownerId);
    if (!a) return false;
    await q(`DELETE FROM social_accounts WHERE id = ? AND owner_id = ?`, [id, ownerId]);
    this.byId.delete(id);
    return true;
  }

  forgetOwner(ownerId) {
    for (const [id, a] of this.byId) if (a.ownerId === ownerId) this.byId.delete(id);
  }
}

export const accounts = new AccountStore();
