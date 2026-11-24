// Loads apps/api/.env into process.env BEFORE any other module reads it.
// Imported first in server.js. Real environment variables always win over the
// file, and lines are `KEY=VALUE` (# comments and blanks ignored).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "..", ".env");

try {
  if (fs.existsSync(envPath)) {
    for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1); // quoted — keep as-is
      } else {
        const hash = value.search(/\s#/); // strip inline comment ("  # ...")
        if (hash !== -1) value = value.slice(0, hash);
        value = value.trim();
      }
      if (key && !(key in process.env)) process.env[key] = value;
    }
    console.log("[env] loaded apps/api/.env");
  }
} catch (e) {
  console.warn(`[env] could not read .env: ${e.message}`);
}
