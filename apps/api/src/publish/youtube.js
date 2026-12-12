// YouTube (Shorts): OAuth 2.0 + resumable uploads (YouTube Data API v3).
//
// Idempotent by construction: the resumable session URI is saved *before* any
// bytes are sent. A retry first asks Google how much it already has
// (PUT bytes */size) and resumes from that offset, or, if the upload already
// completed, picks up the existing video id. A retry never creates a second video.
//
// Scheduling uses YouTube's native publishAt (upload now as private; YouTube
// flips it public at the time), so the server doesn't need to be up then.
//
// NOTE: until your Google Cloud project passes YouTube's API audit, videos
// uploaded through it are locked to private. See README → Publishing.
import fs from "node:fs/promises";

import { config } from "../config.js";
import { PublishError, request } from "./http.js";

// YouTube treats vertical or square videos up to 3 minutes as Shorts; a 16:9
// (or longer) clip is posted as a regular video.
export function isYouTubeShort(clip = {}) {
  const shape = !clip.aspect || ["9:16", "4:5", "1:1"].includes(clip.aspect);
  return shape && !(Number(clip.duration) > 180);
}


const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  // How much of each video people watched, for Results (no RinDrow cost).
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

const withExpiry = (t) => ({ ...t, expires_at: Date.now() + (t.expires_in || 3600) * 1000 });

export default {
  platform: "youtube",
  label: "YouTube",
  privacyOptions: ["public", "unlisted", "private"],
  defaultPrivacy: "private",
  setupHint: "Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET (Google Cloud → OAuth client, YouTube Data API v3 enabled).",

  configured: () => !!(config.youtube.clientId && config.youtube.clientSecret),

  authUrl({ state, redirectUri }) {
    const q = new URLSearchParams({
      client_id: config.youtube.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPES.join(" "),
      access_type: "offline",
      prompt: "select_account consent", // always offer the account and channel picker (connect another channel)
      include_granted_scopes: "true",
      state,
    });
    return `${AUTH}?${q}`;
  },

  async connect({ code, redirectUri }) {
    const { data: tok } = await request(TOKEN, {
      method: "POST",
      form: {
        code, client_id: config.youtube.clientId, client_secret: config.youtube.clientSecret,
        redirect_uri: redirectUri, grant_type: "authorization_code",
      },
    });
    if (!tok.refresh_token) {
      throw new PublishError("Google returned no refresh token. Remove RinDrow's access at myaccount.google.com/permissions and connect again.");
    }
    const { data } = await request(`${API}/channels?part=snippet&mine=true`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    const ch = data.items?.[0];
    if (!ch) throw new PublishError("That Google account has no YouTube channel.");
    return [{
      platform: "youtube",
      externalId: ch.id,
      name: ch.snippet?.title || "YouTube channel",
      handle: ch.snippet?.customUrl || null,
      avatar: ch.snippet?.thumbnails?.default?.url || null,
      tokens: withExpiry(tok),
      capabilities: { schedule: true, privacy: this.privacyOptions },
    }];
  },

  async refresh(tokens) {
    const { data } = await request(TOKEN, {
      method: "POST",
      form: {
        client_id: config.youtube.clientId, client_secret: config.youtube.clientSecret,
        refresh_token: tokens.refresh_token, grant_type: "refresh_token",
      },
    });
    return withExpiry({ ...tokens, ...data, refresh_token: data.refresh_token || tokens.refresh_token });
  },

  // Runs once per attempt. ctx: { accessToken(), file, size, text, job, save(remotePatch) }
  async publish(ctx) {
    const { job, size } = ctx;
    const token = await ctx.accessToken();
    const auth = { Authorization: `Bearer ${token}` };

    if (job.remote?.videoId) return finish(ctx, auth, job.remote.videoId);

    let uploadUrl = job.remote?.uploadUrl || null;
    let offset = 0;
    if (uploadUrl) {
      const res = await request(uploadUrl, {
        method: "PUT", headers: { ...auth, "Content-Range": `bytes */${size}` }, body: "", raw: true,
      });
      if (res.status === 200 || res.status === 201) {
        const v = await res.json();
        await ctx.save({ videoId: v.id });
        return finish(ctx, auth, v.id);
      }
      if (res.status === 308) {
        const range = res.headers.get("range");
        offset = range ? parseInt(range.split("-")[1], 10) + 1 : 0;
      } else if (res.status === 404 || res.status === 410) {
        uploadUrl = null; // session expired (they last ~a week): start over
      } else {
        throw new PublishError(`YouTube upload status check failed (HTTP ${res.status})`, {
          status: res.status, transient: res.status >= 500 || res.status === 429,
        });
      }
    }

    if (!uploadUrl) {
      const status = { privacyStatus: job.privacy || "private", selfDeclaredMadeForKids: false };
      if (job.scheduleAt && job.scheduleAt > Date.now() + 60_000) {
        status.privacyStatus = "private";
        status.publishAt = new Date(job.scheduleAt).toISOString();
      }
      const { res } = await request(UPLOAD, {
        method: "POST",
        headers: { ...auth, "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(size) },
        json: {
          snippet: {
            title: ctx.text.title,
            description: ctx.text.description,
            // Prefer dedicated YouTube keyword tags; fall back to hashtags.
            tags: (job.tags?.length ? job.tags : (job.hashtags || []).map((h) => h.replace(/^#/, ""))).slice(0, 20),
            categoryId: "22",
          },
          status,
        },
      });
      uploadUrl = res.headers.get("location");
      if (!uploadUrl) throw new PublishError("YouTube did not return an upload session.", { transient: true });
      await ctx.save({ uploadUrl });
      offset = 0;
    }

    const buf = await fs.readFile(ctx.file);
    const chunk = buf.subarray(offset);
    const headers = { ...auth, "Content-Type": "video/mp4" };
    if (offset > 0) headers["Content-Range"] = `bytes ${offset}-${size - 1}/${size}`;
    const res = await request(uploadUrl, { method: "PUT", headers, body: chunk, raw: true, timeoutMs: 60 * 60_000 });
    if (res.status === 200 || res.status === 201) {
      const v = await res.json();
      await ctx.save({ videoId: v.id });
      return finish(ctx, auth, v.id);
    }
    const body = await res.text().catch(() => "");
    throw new PublishError(
      res.status === 308 ? "Upload interrupted, will resume" : `YouTube upload failed (HTTP ${res.status}) ${body.slice(0, 200)}`,
      { status: res.status, transient: res.status === 308 || res.status >= 500 || res.status === 429 },
    );
  },
};

// The user's cover as the video's thumbnail, once. YouTube allows custom thumbnails only
// on verified channels; anything that goes wrong becomes a note, never a failed post.
async function finish(ctx, auth, videoId) {
  const result = done(videoId, ctx.job);
  const cover = ctx.cover;
  if (!cover?.file || ctx.job.remote?.thumb) return result;
  let note;
  try {
    const img = await fs.readFile(cover.file);
    const res = await request(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
      method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: img, raw: true, timeoutMs: 120_000,
    });
    if (res.ok) note = "Your cover was set as the thumbnail.";
    else {
      const body = await res.text().catch(() => "");
      note = res.status === 403 || /permission|verif/i.test(body)
        ? "Your cover wasn't set: YouTube allows custom thumbnails on verified channels (verify at youtube.com/verify)."
        : `Your cover wasn't set (YouTube answered ${res.status}).`;
    }
  } catch {
    note = "Your cover couldn't be sent to YouTube.";
  }
  await ctx.save({ thumb: true });
  return { ...result, note: [result.note, note].filter(Boolean).join(" ") };
}

function done(videoId, job) {
  const scheduled = job.scheduleAt && job.scheduleAt > Date.now() + 60_000;
  return {
    status: scheduled ? "scheduled_remote" : "published",
    remoteId: videoId,
    url: isYouTubeShort(job) ? `https://youtube.com/shorts/${videoId}` : `https://youtube.com/watch?v=${videoId}`,
    note: scheduled ? `YouTube will publish it at ${new Date(job.scheduleAt).toLocaleString()}` : null,
  };
}
