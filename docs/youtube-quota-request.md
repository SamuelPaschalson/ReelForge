# YouTube API quota extension: draft answers

For the "YouTube API Services - Audit and Quota Extension Form"
(https://support.google.com/youtube/contact/yt_api_form). Fill in the items in
[brackets] before you send it. Everything else describes how RinDrow works today.

---

## About you

- **Organization / developer name:** [your legal or trading name]
- **Website:** https://rindrow.com
- **Contact email:** [the address you want Google to reply to]
- **Google Cloud project number:** [Cloud console > Dashboard > Project info]
- **API client / OAuth client ID:** [Cloud console > APIs & Services > Credentials]

## Which APIs

- YouTube Data API v3
- YouTube Analytics API

## Describe your API client

RinDrow is a web app for video creators. A creator uploads a video they made or have the
rights to (or pastes a link), and RinDrow cuts it into short clips with captions, or makes a
narrated recap. The creator then publishes the clips to their own YouTube channel, now or
on a schedule they pick.

Creators connect their own channel with Google OAuth. RinDrow only acts on the channel the
signed-in creator connected, and only posts videos that creator chose to post.

## How RinDrow uses the YouTube API

| Call | Scope | What for | Cost per use |
|---|---|---|---|
| videos.insert (resumable upload) | youtube.upload | Post a clip the creator chose, with the title, description, tags and privacy setting they reviewed | 1,600 units |
| thumbnails.set | youtube.upload | Set the cover image the creator picked for that clip | 50 units |
| channels.list (mine=true) | youtube.readonly | Show the connected channel's name in RinDrow | 1 unit, once when the channel is connected |
| videos.list (part=statistics) | youtube.readonly | Read view, like and comment counts for videos RinDrow posted, so the creator's Results page shows which posts worked | 1 unit per 50 videos |
| YouTube Analytics reports | yt-analytics.readonly | Average view percentage and duration for those same videos (optional; the creator can decline this scope) | Analytics quota |

RinDrow does not call search.list, does not read other people's channels, and does not
read comments or subscriber lists.

## Why we need more quota

One upload with its thumbnail costs about 1,650 units, so the default 10,000 units a day
allows about 6 uploads a day **for all RinDrow users together**. A single creator posting a
series (for example 5 parts of one video) uses almost all of it.

- Active creators with a connected YouTube channel: [number]
- Average posts to YouTube per creator per day: [number, e.g. 2]
- Uploads per day today: [number] (about [number x 1,650] units)
- Expected in 3 months: [number] uploads a day

**Requested quota: [e.g. 200,000] units per day**, which covers about [e.g. 120] uploads a
day with thumbnails, plus statistics reads (under 1% of the total).

Statistics reads are kept small on purpose: at most once every 6 hours per video, only for
videos posted in the last 90 days, 50 videos per request.

## How users stay in control

- Normally the creator picks the clip, reviews the title and description, and presses Post
  or sets a schedule. Scheduled posts are listed on the Publishing page and can be cancelled.
- Creators can also turn on Autopilot for a source they own: when that source has a new
  video, RinDrow makes clips and schedules them on the creator's channel at the time and
  pace they set (at most 4 videos a day). Setting it up requires confirming the rights to
  the source, it can post as private so the creator checks first, and it can be paused or
  deleted at any time. Every Autopilot post is listed and labelled on the Publishing page.
- Uploads go to YouTube as private or scheduled when the creator asks; RinDrow never
  changes a video after it is posted.
- Creators confirm they have the rights to every video they upload.
- Creators can disconnect a channel at any time in RinDrow (stored tokens are deleted), or
  revoke access at https://myaccount.google.com/permissions.

## Data handling

- OAuth tokens are stored encrypted in our database and used only for the channel's owner.
- Statistics from YouTube are refreshed every few hours, are never kept more than 30 days
  without a refresh, and are deleted when the channel is disconnected.
- YouTube data is shown only to the creator who owns the channel. It is not sold, shared,
  or used for advertising.
- Video files are deleted from our storage within 7 days of being made.
- Privacy policy: https://rindrow.com/privacy (section "YouTube, Google, TikTok and Meta")
- Terms of service: https://rindrow.com/terms

## Screencast

[Link to an unlisted YouTube video, 2 to 4 minutes, showing:
1. Signing in to RinDrow and connecting a YouTube channel (the Google consent screen with
   the scopes visible).
2. Making clips from a video.
3. Opening a clip, reviewing the title and description, and posting it (or scheduling it).
4. The video appearing on the YouTube channel.
5. The Results page showing its views.
6. Disconnecting the channel in RinDrow.]

## Anything else

RinDrow follows the YouTube API Services Terms of Service and Developer Policies. Each
upload is a creator's own action on their own channel, and we would rather have a quota
that matches real use than ask creators to bring their own Google Cloud project.
