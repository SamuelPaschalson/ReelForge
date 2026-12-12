// TikTok: Login Kit OAuth v2 + Content Posting API.
//
// Two modes:
//   draft   (default) "Upload to inbox": the video lands in the creator's
//           TikTok inbox/drafts and they tap Post in the app. Works for apps
//           that haven't passed TikTok's audit, and keeps a human in the loop.
//   direct  "Direct Post": publishes immediately. Unaudited apps may only post
//           with privacy SELF_ONLY, TikTok enforces this, we surface it.
//
// Idempotency: publish_id is saved right after init. A retry checks that
// publish's status first and only re-initialises if TikTok reports FAILED, so
// a crash between "upload finished" and "we recorded it" can't double-post.
import fs from "node:fs/promises";

import { config } from "../config.js";
import { PublishError, request } from "./http.js";

const AUTH = "https://www.tiktok.com/v2/auth/authorize/";
const API = "https://open.tiktokapis.com/v2";
const MB = 1024 * 1024;

const withExpiry = (t) => ({ ...t, expires_at: Date.now() + (t.expires_in || 86400) * 1000 });

export function chunkPlan(size) {
  if (size <= 64 * MB) return { chunkSize: size, total: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, total: Math.floor(size / chunkSize) }; // last chunk absorbs the remainder
}

export default {
  platform: "tiktok",
  label: "TikTok",
  privacyOptions: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"],
  defaultPrivacy: "SELF_ONLY",
  setupHint: "Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET (TikTok for Developers app with Login Kit + Content Posting API). TikTok requires an https redirect URI, so set PUBLIC_BASE_URL to a tunnel/domain.",

  configured: () => !!(config.tiktok.clientKey && config.tiktok.clientSecret),

  authUrl({ state, redirectUri }) {
    const q = new URLSearchParams({
      client_key: config.tiktok.clientKey,
      scope: "user.info.basic,video.upload,video.publish",
      response_type: "code",
      redirect_uri: redirectUri,
      state,
    });
    return `${AUTH}?${q}`;
  },

  async connect({ code, redirectUri }) {
    const { data: tok } = await request(`${API}/oauth/token/`, {
      method: "POST",
      form: {
        client_key: config.tiktok.clientKey, client_secret: config.tiktok.clientSecret,
        code, grant_type: "authorization_code", redirect_uri: redirectUri,
      },
    });
    if (!tok.access_token) throw new PublishError(tok.error_description || "TikTok did not return a token.");
    const { data } = await request(`${API}/user/info/?fields=open_id,display_name,avatar_url,username`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    const u = data?.data?.user || {};
    return [{
      platform: "tiktok",
      externalId: tok.open_id || u.open_id,
      name: u.display_name || "TikTok account",
      handle: u.username ? `@${u.username}` : null,
      avatar: u.avatar_url || null,
      tokens: withExpiry(tok),
      capabilities: { schedule: true, privacy: this.privacyOptions, modes: ["draft", "direct"] },
    }];
  },

  async refresh(tokens) {
    const { data } = await request(`${API}/oauth/token/`, {
      method: "POST",
      form: {
        client_key: config.tiktok.clientKey, client_secret: config.tiktok.clientSecret,
        grant_type: "refresh_token", refresh_token: tokens.refresh_token,
      },
    });
    return withExpiry({ ...tokens, ...data });
  },

  async publish(ctx) {
    const { job } = ctx;
    const auth = { Authorization: `Bearer ${await ctx.accessToken()}` };

    if (job.remote?.publishId) {
      const st = await fetchStatus(job.remote.publishId, auth);
      if (st.status !== "FAILED") {
        if (st.status === "PROCESSING_UPLOAD" && !job.remote.uploaded && job.remote.uploadUrl) {
          await uploadChunks(ctx, job.remote.uploadUrl);
          await ctx.save({ uploaded: true });
          return { status: "processing" };
        }
        return interpret(st, ctx);
      }
      await ctx.save({ publishId: null, uploadUrl: null, uploaded: false, lastFail: st.fail_reason || null });
    }

    const { chunkSize, total } = chunkPlan(ctx.size);
    const source_info = { source: "FILE_UPLOAD", video_size: ctx.size, chunk_size: chunkSize, total_chunk_count: total };
    let init;
    if ((job.tiktokMode || "draft") === "direct") {
      const { data: ci } = await request(`${API}/post/publish/creator_info/query/`, {
        method: "POST", headers: auth, json: {},
      });
      const info = ci?.data || {};
      const options = info.privacy_level_options || [];
      const privacy = job.privacy || "SELF_ONLY";
      if (options.length && !options.includes(privacy)) {
        throw new PublishError(
          `TikTok only allows these privacy levels for this account/app: ${options.join(", ")}` +
          (options.length === 1 && options[0] === "SELF_ONLY" ? " (apps that haven't passed TikTok's audit can only post privately, so use Draft mode)." : "."),
        );
      }
      if (info.max_video_post_duration_sec && ctx.duration > info.max_video_post_duration_sec) {
        throw new PublishError(`This account can post videos up to ${info.max_video_post_duration_sec}s.`);
      }
      ({ data: init } = await request(`${API}/post/publish/video/init/`, {
        method: "POST", headers: auth,
        json: {
          post_info: {
            title: ctx.text.caption.slice(0, 2200),
            privacy_level: privacy,
            disable_duet: false, disable_comment: false, disable_stitch: false,
            video_cover_timestamp_ms: ctx.cover?.t != null ? Math.max(0, Math.round(ctx.cover.t * 1000)) : 1000,
          },
          source_info,
        },
      }));
    } else {
      ({ data: init } = await request(`${API}/post/publish/inbox/video/init/`, {
        method: "POST", headers: auth, json: { source_info },
      }));
    }
    const publishId = init?.data?.publish_id;
    const uploadUrl = init?.data?.upload_url;
    if (!publishId || !uploadUrl) throw new PublishError("TikTok did not return an upload URL.", { transient: true });
    await ctx.save({ publishId, uploadUrl, uploaded: false });

    await uploadChunks(ctx, uploadUrl);
    await ctx.save({ uploaded: true });
    return { status: "processing" };
  },

  async poll(ctx) {
    const auth = { Authorization: `Bearer ${await ctx.accessToken()}` };
    return interpret(await fetchStatus(ctx.job.remote.publishId, auth), ctx);
  },
};

async function fetchStatus(publishId, auth) {
  const { data } = await request(`${API}/post/publish/status/fetch/`, {
    method: "POST", headers: auth, json: { publish_id: publishId },
  });
  return data?.data || {};
}

function interpret(st, ctx) {
  switch (st.status) {
    case "PUBLISH_COMPLETE": {
      const postId = st.publicaly_available_post_id?.[0];
      const handle = ctx.account.handle?.replace(/^@/, "");
      return {
        status: "published",
        remoteId: String(postId || ctx.job.remote.publishId),
        url: postId && handle ? `https://www.tiktok.com/@${handle}/video/${postId}` : null,
      };
    }
    case "SEND_TO_USER_INBOX":
      return { status: "inbox", remoteId: ctx.job.remote.publishId, note: "Sent to your TikTok inbox. Open TikTok to finish posting." };
    case "FAILED":
      throw new PublishError(`TikTok rejected the video: ${st.fail_reason || "unknown reason"}`);
    default:
      return { status: "processing" };
  }
}

async function uploadChunks(ctx, uploadUrl) {
  const buf = await fs.readFile(ctx.file);
  const size = buf.length;
  const { chunkSize, total } = chunkPlan(size);
  for (let i = 0; i < total; i++) {
    const start = i * chunkSize;
    const end = i === total - 1 ? size - 1 : start + chunkSize - 1;
    const res = await request(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Range": `bytes ${start}-${end}/${size}` },
      body: buf.subarray(start, end + 1),
      raw: true,
      timeoutMs: 30 * 60_000,
    });
    if (![200, 201, 206].includes(res.status)) {
      throw new PublishError(`TikTok chunk upload failed (HTTP ${res.status})`, {
        status: res.status, transient: res.status >= 500 || res.status === 429,
      });
    }
  }
}
