// Adapter stubs for platforms that need their own developer app + approval.
// Each follows the same interface as the YouTube adapter; implement `publish`
// (and a connect flow) once the platform's credentials are available.

function makeStub({ id, label, envKeys, note }) {
  return {
    id,
    label,
    scopes: [],
    configured: () => envKeys.every((k) => !!process.env[k]),
    async publish() {
      throw new Error(`${label} publishing isn't set up yet. ${note}`);
    },
  };
}

export const tiktok = makeStub({
  id: "tiktok",
  label: "TikTok",
  envKeys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  note: "Register a TikTok app (Content Posting API); unaudited apps can only post private/draft until approved.",
});

export const instagram = makeStub({
  id: "instagram",
  label: "Instagram",
  envKeys: ["META_APP_ID", "META_APP_SECRET"],
  note: "Needs a Meta app + an eligible Instagram Business/Creator account and app review.",
});

export const facebook = makeStub({
  id: "facebook",
  label: "Facebook",
  envKeys: ["META_APP_ID", "META_APP_SECRET"],
  note: "Needs a Meta app + an eligible Facebook Page and permissions.",
});
