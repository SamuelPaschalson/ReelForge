import { DownloadIcon, ArrowRight } from "../Icons.jsx";

const configuredWindowsUrl = import.meta.env.VITE_DESKTOP_WINDOWS_URL || "";
const WINDOWS_URL = /^https:\/\//i.test(configuredWindowsUrl) ? configuredWindowsUrl : "";

function WindowsMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 fill-current"><path d="M2 5.2 10.5 4v7.7H2V5.2Zm10  -1.5L22 2v9.7H12V3.7ZM2 12.9h8.5v7.7L2 19.4v-6.5Zm10 0h10v9.7l-10-1.4v-8.3Z" /></svg>;
}

function AppleMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 fill-current"><path d="M16.8 12.8c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.8.8-3.5.8s-1.8-.8-3-.8c-1.6 0-3.1 1-3.9 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.7 2.5 2.9 2.4 1.1 0 1.6-.7 3-.7s1.9.7 3.1.7 2-1.2 2.8-2.4c.9-1.3 1.2-2.7 1.2-2.8-.1 0-2.5-1-2.5-4.3ZM14.5 6.2c.6-.8 1-1.9.9-3-1 .1-2.2.7-2.9 1.5-.6.7-1.1 1.8-1 2.9 1.1.1 2.3-.6 3-1.4Z" /></svg>;
}

export default function DesktopDownloads() {
  return (
    <section id="desktop" className="wrap scroll-mt-24 py-12 sm:py-20">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <p className="kicker">RinDrow desktop</p>
          <h2 className="h-section mt-4">Keep the heavy video work on your computer.</h2>
          <p className="mt-4 leading-relaxed text-ink-500">A new Windows desktop app is in development, following our hosted sign-in and server-checked plan design. Your PC will handle the heavy video processing. The public installer will be added after that release is ready.</p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <article className="flex flex-col justify-between rounded-2xl border border-line bg-paper p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#e9e7ff] text-[#24204a]"><WindowsMark /></span><div><h3 className="font-display text-xl font-bold">Windows</h3><p className="mt-1 text-sm text-ink-500">Installer · .exe</p></div></div>
              <span className="rounded-full bg-cream-100 px-3 py-1 text-xs font-bold text-ink-500">In development</span>
            </div>
            <p className="mt-6 text-sm leading-relaxed text-ink-500">We’re building the release around account sign-in and plan checks on our server, with video processing on your computer.</p>
            {WINDOWS_URL ? <a data-analytics="desktop_windows_download" data-analytics-event="download_click" className="btn-primary mt-7 w-full" href={WINDOWS_URL}><DownloadIcon width="17" height="17" />Download for Windows</a> : <a data-analytics="desktop_windows_waitlist" className="btn-ghost mt-7 w-full justify-center" href="#waitlist">Get Windows launch updates <ArrowRight width="16" height="16" /></a>}
          </article>
          <article className="flex flex-col justify-between rounded-2xl border border-line bg-paper p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-cream-100 text-ink"><AppleMark /></span><div><h3 className="font-display text-xl font-bold">macOS</h3><p className="mt-1 text-sm text-ink-500">Apple silicon and Intel</p></div></div>
              <span className="rounded-full bg-cream-100 px-3 py-1 text-xs font-bold text-ink-500">Coming soon</span>
            </div>
            <p className="mt-6 text-sm leading-relaxed text-ink-500">We’re planning the Mac build after the Windows release and sign-in flow are ready.</p>
            <a data-analytics="desktop_macos_waitlist" className="btn-ghost mt-7 w-full justify-center" href="#waitlist">Get launch updates <ArrowRight width="16" height="16" /></a>
          </article>
        </div>
      </div>
    </section>
  );
}
