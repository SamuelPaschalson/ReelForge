#!/usr/bin/env node
// Create (or update) a ReelForge account from the command line.
//
//   npm run user:create -- --email boss@company.com --name "Boss" --role superadmin
//   npm run user:create -- --email ada@example.com --name "Ada" --plan pro
//   npm run user:create -- --email ada@example.com --reset-password
//
// Options: --email (required) --name --role superadmin|staff|user
//          --plan free|creator|pro --password <pw> (else a strong one is
//          generated and printed once) --reset-password (for existing users)
import crypto from "node:crypto";

import "../src/config.js"; // loads apps/api/.env
import { initDb, closeDb, q, qOne } from "../src/db.js";
import { hashPassword } from "../src/crypto.js";
import { PLANS, ROLES, normalizeEmail, validatePassword } from "../src/auth.js";

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const generated = () => {
  // 20 chars, unambiguous alphabet, ~118 bits.
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.randomBytes(20), (b) => alphabet[b % alphabet.length]).join("");
};

const opt = args(process.argv.slice(2));
const email = normalizeEmail(opt.email);
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
  console.error("Usage: npm run user:create -- --email you@example.com [--name \"You\"] [--role superadmin|staff|user] [--plan free|creator|pro] [--password ...]");
  process.exit(1);
}
if (opt.role && !ROLES.includes(opt.role)) { console.error(`--role must be one of: ${ROLES.join(", ")}`); process.exit(1); }
if (opt.plan && !PLANS[opt.plan]) { console.error(`--plan must be one of: ${Object.keys(PLANS).join(", ")}`); process.exit(1); }

try {
  await initDb();
  const now = Date.now();
  const existing = await qOne(`SELECT * FROM users WHERE email = ?`, [email]);
  let password = typeof opt.password === "string" ? opt.password : null;
  if (password) validatePassword(password, email);

  if (existing) {
    const sets = [];
    const vals = [];
    if (opt.name && typeof opt.name === "string") { sets.push("name = ?"); vals.push(opt.name.trim().slice(0, 80)); }
    if (opt.role) { sets.push("role = ?"); vals.push(opt.role); }
    if (opt.plan) { sets.push("plan = ?"); vals.push(opt.plan); }
    if (password || opt["reset-password"]) {
      password ||= generated();
      sets.push("password_hash = ?"); vals.push(hashPassword(password));
    }
    sets.push("status = 'active'", "updated_at = ?"); vals.push(now);
    await q(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...vals, existing.id]);
    if (password) await q(`DELETE FROM sessions WHERE user_id = ?`, [existing.id]); // old logins end
    const u = await qOne(`SELECT * FROM users WHERE id = ?`, [existing.id]);
    console.log(`\nUpdated ${u.email}  (role: ${u.role}, plan: ${u.plan})`);
  } else {
    password ||= generated();
    const id = `u_${crypto.randomBytes(12).toString("base64url")}`;
    const name = (typeof opt.name === "string" && opt.name.trim()) || email.split("@")[0];
    await q(
      `INSERT INTO users (id, email, name, password_hash, role, plan, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id, email, name.slice(0, 80), hashPassword(password), opt.role || "user", opt.plan || "free", now, now],
    );
    console.log(`\nCreated ${email}  (role: ${opt.role || "user"}, plan: ${opt.plan || "free"})`);
  }
  if (password) console.log(`Password: ${password}\n(shown once; change it in Account settings after logging in)`);
  console.log("");
} catch (e) {
  console.error(`Failed: ${e.message}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
