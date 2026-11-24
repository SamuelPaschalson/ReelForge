import { Router } from "express";
import { requireRole } from "./auth.js";
import { listUsers, getUserById, updateUserFields } from "./db.js";

const router = Router();

const PLANS = new Set(["free", "creator", "pro"]);
const ROLES = new Set(["user", "staff", "superadmin"]);
const STATUSES = new Set(["active", "suspended"]);

function adminUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    plan: u.plan,
    status: u.status,
    nProjects: Number(u.n_projects || 0),
    createdAt: Number(u.created_at),
    hasPassword: !!u.password_hash,
    google: !!u.google_id,
  };
}

// Staff and super admins can view all accounts.
router.get("/users", requireRole("superadmin", "staff"), async (_req, res) => {
  const users = await listUsers();
  res.json(users.map(adminUser));
});

// Staff and super admins can change a user's plan.
router.patch("/users/:id/plan", requireRole("superadmin", "staff"), async (req, res) => {
  const { plan } = req.body || {};
  if (!PLANS.has(plan)) return res.status(400).json({ error: "Invalid plan." });
  const u = await getUserById(req.params.id);
  if (!u) return res.status(404).json({ error: "User not found." });
  res.json(adminUser({ ...(await updateUserFields(u.id, { plan })), n_projects: u.n_projects }));
});

// Staff and super admins can suspend/reactivate (but not themselves).
router.patch("/users/:id/status", requireRole("superadmin", "staff"), async (req, res) => {
  const { status } = req.body || {};
  if (!STATUSES.has(status)) return res.status(400).json({ error: "Invalid status." });
  if (req.params.id === req.user.id) return res.status(400).json({ error: "You can't change your own status." });
  const u = await getUserById(req.params.id);
  if (!u) return res.status(404).json({ error: "User not found." });
  res.json(adminUser({ ...(await updateUserFields(u.id, { status })), n_projects: u.n_projects }));
});

// Only super admins can change roles (and not their own — avoids self-lockout).
router.patch("/users/:id/role", requireRole("superadmin"), async (req, res) => {
  const { role } = req.body || {};
  if (!ROLES.has(role)) return res.status(400).json({ error: "Invalid role." });
  if (req.params.id === req.user.id) return res.status(400).json({ error: "You can't change your own role." });
  const u = await getUserById(req.params.id);
  if (!u) return res.status(404).json({ error: "User not found." });
  res.json(adminUser({ ...(await updateUserFields(u.id, { role })), n_projects: u.n_projects }));
});

export default router;
