import { Router } from "express";
import { nanoid } from "nanoid";
import { authRequired } from "./auth.js";
import { dbEnabled, listBrandProfiles, createBrandProfile, deleteBrandProfile } from "./db.js";

const router = Router();

function requireDb(res) {
  if (!dbEnabled()) { res.status(503).json({ error: "Saving brand kits needs the database configured." }); return false; }
  return true;
}

// Keep only known caption/brand fields when persisting.
function cleanConfig(c) {
  if (!c || typeof c !== "object") return {};
  const out = {};
  for (const k of ["preset", "font", "position", "size", "textColor", "outlineColor", "uppercase"]) {
    if (k in c) out[k] = c[k];
  }
  return out;
}

router.get("/", authRequired, async (req, res) => {
  res.json(await listBrandProfiles(req.user.id));
});

router.post("/", authRequired, async (req, res) => {
  if (!requireDb(res)) return;
  const { name, config } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: "Give your brand kit a name." });
  const kit = await createBrandProfile({
    id: nanoid(16),
    userId: req.user.id,
    name: name.trim().slice(0, 120),
    config: cleanConfig(config),
  });
  res.status(201).json(kit);
});

router.delete("/:id", authRequired, async (req, res) => {
  if (!requireDb(res)) return;
  const ok = await deleteBrandProfile(req.params.id, req.user.id);
  if (!ok) return res.status(404).json({ error: "Not found." });
  res.json({ ok: true });
});

export default router;
