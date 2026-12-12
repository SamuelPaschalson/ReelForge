// Meta: Facebook Login OAuth + Graph API: Instagram Reels and Facebook Page Reels.
//
// One "Connect Meta" yields one RinDrow account per Facebook Page you manage
// and one per Instagram professional account linked to those Pages.
//
// Uploads use Meta's resumable upload host (rupload.facebook.com), so no public
// URL for the video is needed: it works from a laptop.
//
// Idempotency: the IG media container id / FB video id is saved before any
// bytes move. Retries inspect that object's status (FINISHED -> just publish,
// PUBLISHED -> already done) instead of creating a new post.
import fs from "node:fs/promises";

import { config } from "../config.js";
import { PublishError, request } from "./http.js";

const v = () => config.meta.graphVersion;
const GRAPH = () => `https://graph.facebook.com/${v()}`;
const SCOPES = [
  "pages_show_list", "pages_read_engagement", "pages_manage_posts",
  "instagram_basic", "instagram_content_publish", "business_management",
];

async function graph(path, { method = "GET", params = {}, token } = {}) {
  const url = new URL(`${GRAPH()}/${path.replace(/^\//, "")}`);
  const form = { ...params, access_token: token };
  if (method === "GET") {
    for (const [k, val] of Object.entries(form)) url.searchParams.set(k, String(val));
    return (await request(url.toString())).data;
  }
  return (await request(url.toString(), { method, form })).data;
}

async function rupload(url, token, buf) {
  const { data } = await request(url, {
    method: "POST",
    headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(buf.length) },
    body: buf,
    timeoutMs: 60 * 60_000,
  });
  if (data && data.success === false) throw new PublishError("Meta rejected the upload.", { transient: true });
}

const instagram = {
  platform: "instagram",
  label: "Instagram Reels",
  privacyOptions: [],
  async publish(ctx) {
    const { job, account } = ctx;
    const token = (await ctx.tokens()).pageToken;
    const igId = account.externalId;

    if (job.remote?.mediaId) return igDone(job.remote.mediaId, token);
    if (job.remote?.containerId) {
      const st = await graph(job.remote.containerId, { params: { fields: "status_code,status" }, token });
      if (st.status_code === "PUBLISHED") return { status: "published", remoteId: job.remote.containerId, url: null };
      if (st.status_code === "FINISHED") return publishContainer(ctx, igId, token);
      if (st.status_code === "IN_PROGRESS" && job.remote.uploaded) return { status: "processing" };
      if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
        await ctx.save({ containerId: null, uploaded: false });
      }
    }

    let containerId = ctx.job.remote?.containerId;
    if (!containerId) {
      // Instagram allows 50 API posts per account per 24 h: check before uploading.
      try {
        const lim = await graph(`${igId}/content_publishing_limit`, { params: { fields: "quota_usage,config" }, token });
        const row = lim?.data?.[0];
        const total = row?.config?.quota_total;
        if (total && row.quota_usage >= total) {
          throw new PublishError("Instagram's content publishing limit for today is reached for this account.");
        }
      } catch (e) {
        if (/publishing limit/.test(e.message)) throw e; // anything else: carry on, Instagram will say
      }
      const c = await graph(`${igId}/media`, {
        method: "POST", token,
        params: {
          media_type: "REELS", upload_type: "resumable", caption: ctx.text.caption.slice(0, 2200), share_to_feed: "true",
          ...(ctx.cover?.t != null ? { thumb_offset: String(Math.max(0, Math.round(ctx.cover.t * 1000))) } : {}),
        },
      });
      containerId = c.id;
      await ctx.save({ containerId, uploaded: false });
    }
    await rupload(`https://rupload.facebook.com/ig-api-upload/${v()}/${containerId}`, token, await fs.readFile(ctx.file));
    await ctx.save({ uploaded: true });
    return { status: "processing" };
  },

  async poll(ctx) {
    const token = (await ctx.tokens()).pageToken;
    const st = await graph(ctx.job.remote.containerId, { params: { fields: "status_code,status" }, token });
    if (st.status_code === "FINISHED") return publishContainer(ctx, ctx.account.externalId, token);
    if (st.status_code === "PUBLISHED") return { status: "published", remoteId: ctx.job.remote.containerId, url: null };
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
      throw new PublishError(`Instagram couldn't process the video: ${st.status || st.status_code}`);
    }
    return { status: "processing" };
  },
};

async function publishContainer(ctx, igId, token) {
  const r = await graph(`${igId}/media_publish`, { method: "POST", token, params: { creation_id: ctx.job.remote.containerId } });
  await ctx.save({ mediaId: r.id });
  return igDone(r.id, token);
}

async function igDone(mediaId, token) {
  let url = null;
  try {
    url = (await graph(mediaId, { params: { fields: "permalink" }, token })).permalink || null;
  } catch { /* permalink is cosmetic */ }
  return { status: "published", remoteId: mediaId, url };
}

const facebook = {
  platform: "facebook",
  label: "Facebook Reels",
  privacyOptions: [],
  async publish(ctx) {
    const { job, account } = ctx;
    const token = (await ctx.tokens()).pageToken;
    const pageId = account.externalId;
    if (job.remote?.finished) return this.poll(ctx);

    let videoId = job.remote?.videoId;
    if (!videoId) {
      const s = await graph(`${pageId}/video_reels`, { method: "POST", token, params: { upload_phase: "start" } });
      videoId = s.video_id;
      await ctx.save({ videoId, uploaded: false });
    }
    if (!ctx.job.remote.uploaded) {
      await rupload(`https://rupload.facebook.com/video-upload/${v()}/${videoId}`, token, await fs.readFile(ctx.file));
      await ctx.save({ uploaded: true });
    }
    await graph(`${pageId}/video_reels`, {
      method: "POST", token,
      params: { upload_phase: "finish", video_id: videoId, video_state: "PUBLISHED", description: ctx.text.caption.slice(0, 2200) },
    });
    await ctx.save({ finished: true });
    return { status: "processing" };
  },

  async poll(ctx) {
    const token = (await ctx.tokens()).pageToken;
    const id = ctx.job.remote.videoId;
    const st = await graph(id, { params: { fields: "status" }, token });
    const vs = st.status?.video_status;
    if (vs === "error") throw new PublishError(`Facebook couldn't process the video: ${JSON.stringify(st.status?.processing_phase?.error || {})}`);
    if (vs === "ready" || st.status?.publishing_phase?.status === "complete") {
      return { status: "published", remoteId: id, url: `https://www.facebook.com/reel/${id}` };
    }
    return { status: "processing" };
  },
};

// The OAuth "provider", connect() fans out into facebook + instagram accounts.
export default {
  platform: "meta",
  label: "Instagram + Facebook",
  setupHint: "Set META_APP_ID and META_APP_SECRET (Meta app with Facebook Login + Instagram Graph API). Instagram needs a professional account linked to a Facebook Page.",
  configured: () => !!(config.meta.appId && config.meta.appSecret),
  targets: { instagram, facebook },

  authUrl({ state, redirectUri }) {
    const q = new URLSearchParams({
      client_id: config.meta.appId, redirect_uri: redirectUri, state,
      scope: SCOPES.join(","), response_type: "code",
    });
    return `https://www.facebook.com/${v()}/dialog/oauth?${q}`;
  },

  async connect({ code, redirectUri }) {
    const short = await graph("oauth/access_token", {
      params: { client_id: config.meta.appId, client_secret: config.meta.appSecret, redirect_uri: redirectUri, code },
    });
    const long = await graph("oauth/access_token", {
      params: {
        grant_type: "fb_exchange_token", client_id: config.meta.appId,
        client_secret: config.meta.appSecret, fb_exchange_token: short.access_token,
      },
    });
    const pages = await graph("me/accounts", {
      token: long.access_token,
      params: { fields: "id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}", limit: 100 },
    });
    const out = [];
    for (const p of pages.data || []) {
      // Page tokens minted from a long-lived user token don't expire.
      out.push({
        platform: "facebook", externalId: p.id, name: p.name, handle: null,
        avatar: p.picture?.data?.url || null, tokens: { pageToken: p.access_token },
        meta: { pageId: p.id }, capabilities: { schedule: true },
      });
      const ig = p.instagram_business_account;
      if (ig) {
        out.push({
          platform: "instagram", externalId: ig.id, name: ig.username || `${p.name} (Instagram)`,
          handle: ig.username ? `@${ig.username}` : null, avatar: ig.profile_picture_url || null,
          tokens: { pageToken: p.access_token }, meta: { pageId: p.id }, capabilities: { schedule: true },
        });
      }
    }
    if (!out.length) throw new PublishError("No Facebook Pages found on that account (Instagram publishing also needs a Page).");
    return out;
  },
};
