// Runs publishing jobs: resolves the clip file + connected account, calls the
// platform adapter, records the result. A lightweight interval scheduler picks
// up due (scheduled/queued) jobs; immediate jobs are also run on creation.
import { getPublisher } from "./publishers/index.js";
import { clipFile } from "./engine.js";
import { duePublishingJobs, updatePublishingJob, getSocialAccountWithTokens } from "./db.js";

let timer = null;

export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => tick().catch(() => {}), 15000);
}

async function tick() {
  const jobs = await duePublishingJobs(Date.now());
  for (const j of jobs) await processJob(j);
}

export async function processJob(j) {
  await updatePublishingJob(j.id, { status: "publishing" });
  try {
    const publisher = getPublisher(j.platform);
    if (!publisher) throw new Error("Unknown platform.");
    const account = await getSocialAccountWithTokens(j.user_id, j.platform);
    if (!account) throw new Error(`No connected ${j.platform} account.`);
    const file = clipFile(j.project_id, j.clip_key, ".mp4");
    if (!file) throw new Error("Clip file not found.");
    const result = await publisher.publish({
      account, filePath: file, title: j.title, description: j.description, privacy: j.privacy,
    });
    await updatePublishingJob(j.id, { status: "done", resultUrl: result.url });
  } catch (e) {
    await updatePublishingJob(j.id, { status: "failed", error: String(e.message || e).slice(0, 500) });
  }
}
