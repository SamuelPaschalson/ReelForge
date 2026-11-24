// YouTube publisher — resumable upload via the Data API v3.
// Uses the account's stored OAuth refresh token (connect flow requests the
// youtube.upload scope with access_type=offline). Reuses the Google app creds.
import fs from "node:fs";

export const id = "youtube";
export const label = "YouTube";
export const scopes = ["https://www.googleapis.com/auth/youtube.upload"];

export function configured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

async function freshAccessToken(account) {
  if (!account.refreshToken) return account.accessToken;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const t = await res.json();
  if (!t.access_token) throw new Error("Could not refresh the YouTube access token.");
  return t.access_token;
}

export async function publish({ account, filePath, title, description, privacy }) {
  if (!configured()) throw new Error("YouTube isn't configured (set GOOGLE_CLIENT_ID/SECRET).");
  const token = await freshAccessToken(account);

  const meta = {
    snippet: { title: (title || "Clip").slice(0, 100), description: (description || "").slice(0, 4900) },
    status: { privacyStatus: ["private", "unlisted", "public"].includes(privacy) ? privacy : "private" },
  };
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/*",
      },
      body: JSON.stringify(meta),
    }
  );
  if (!init.ok) throw new Error(`YouTube init failed (${init.status}): ${(await init.text()).slice(0, 300)}`);
  const uploadUrl = init.headers.get("location");
  if (!uploadUrl) throw new Error("YouTube did not return an upload URL.");

  const bytes = fs.readFileSync(filePath);
  const up = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "video/*" }, body: bytes });
  const result = await up.json().catch(() => ({}));
  if (!result.id) throw new Error(`YouTube upload failed: ${JSON.stringify(result).slice(0, 300)}`);
  return { url: `https://youtu.be/${result.id}`, ref: result.id };
}

export default { id, label, scopes, configured, publish };
