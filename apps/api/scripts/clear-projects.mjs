// One-off: remove every project + clip + publishing job from the database
// (keeps users, brand kits, connected accounts). Run: node scripts/clear-projects.mjs
import "../src/env.js";
import { initDb, clearAllProjects, dbEnabled } from "../src/db.js";

await initDb();
if (!dbEnabled()) {
  console.log("MySQL not configured — nothing to clear.");
  process.exit(0);
}
const n = await clearAllProjects();
console.log(`Cleared ${n} project(s) and their clips + publishing jobs.`);
process.exit(0);
