import { useEffect, useMemo, useState } from "react";
import { openCookieSettings } from "../components/CookieConsent.jsx";

// Privacy Policy + Terms of Service. Written to match what RinDrow actually
// does with data (see apps/api). Company details come from the environment so
// the operator can set them without code changes:
//   VITE_LEGAL_ENTITY       registered company name      (default "RinDrow")
//   VITE_LEGAL_EMAIL        privacy / legal contact      (strongly recommended)
//   VITE_LEGAL_ADDRESS      postal address               (optional)
//   VITE_LEGAL_JURISDICTION governing law, e.g. "Nigeria" or "the State of Delaware, USA"
// Have a lawyer review both documents before launch.

const ENTITY = import.meta.env.VITE_LEGAL_ENTITY || "RinDrow";
const EMAIL = import.meta.env.VITE_LEGAL_EMAIL || "";
const ADDRESS = import.meta.env.VITE_LEGAL_ADDRESS || "";
const JURISDICTION = import.meta.env.VITE_LEGAL_JURISDICTION || "";
const UPDATED = "2 December 2026";

function Contact() {
  return EMAIL
    ? <a href={`mailto:${EMAIL}`} className="font-semibold text-clay-600 underline-offset-4 hover:underline">{EMAIL}</a>
    : <span>the contact details on our website</span>;
}

const PRIVACY = [
  ["overview", "Overview", (
    <>
      <p>This Privacy Policy explains how {ENTITY} ("RinDrow", "we", "us") collects, uses and protects your information when you use the RinDrow website and app (the "Service"). We collect only what we need to run the Service, we never sell your personal information, and we don't use your videos to advertise to you.</p>
    </>
  )],
  ["collect", "Information we collect", (
    <>
      <p><b>Account information.</b> When you create an account: your name, email address and a securely hashed password, or your Google account ID if you sign in with Google. We record when you last signed in.</p>
      <p><b>Launch waitlist.</b> If you join the launch list, we store the email address you provide, an optional name, when you consented to launch updates, and whether you later linked an account. We use it to contact you about RinDrow launch and early access. You can ask us to remove it by contacting <Contact />.</p>
      <p><b>Your content.</b> Videos you upload or links you submit, and everything we make from them: transcripts, clips, parts, captions, subtitles, thumbnails, titles and descriptions, plus the options you chose.</p>
      <p><b>Connected channels.</b> When you connect YouTube, TikTok, Instagram or Facebook, we store the access tokens those platforms issue (encrypted) and basic channel details such as the channel name, so we can publish on your behalf. We only post what you ask us to post.</p>
      <p><b>Billing.</b> Payments are processed by Stripe. We receive your plan, payment status and a Stripe customer reference. We never see or store your full card number.</p>
      <p><b>Product analytics.</b> By default, we record first-party page visits and selected button actions, along with a random browser identifier. If you're signed in, usage events are associated with your account. Choose “Essential only” in the cookie notice or Cookie settings to turn this off. We don't use ad trackers or track you across other sites.</p>
      <p><b>Technical data.</b> IP address, browser and device type, and security logs (for example sign-in attempts), used to keep the Service secure and prevent abuse.</p>
      <p><b>Guests.</b> If you try RinDrow without an account, we set a guest cookie so your projects stay linked to your browser.</p>
    </>
  )],
  ["use", "How we use your information", (
    <ul>
      <li>To provide the Service: process your videos, create clips and parts, show previews, and deliver downloads.</li>
      <li>To publish to the channels you connect, only when you ask us to, at the time you choose.</li>
      <li>To run your account, billing and plan limits.</li>
      <li>To keep the Service safe: authenticate you, prevent fraud and abuse, and fix problems.</li>
      <li>To understand how people use RinDrow and improve it, using first-party product analytics unless you turn them off in Cookie settings.</li>
      <li>To contact you about your account, security, or changes to these terms. We send launch and early-access email only if you opted in through the waitlist.</li>
    </ul>
  )],
  ["ai", "AI processing", (
    <>
      <p>To rank moments, write titles and translate captions, we send short transcript excerpts (text, not video) to our AI provider. The provider processes them only to return results to us and doesn't use them to train its models under our agreement. Your videos are processed on our own infrastructure.</p>
      <p className="mt-3">If you connect your own AI account (for example to make explainer videos), the material you give us for that feature is sent to that provider under your account and your agreement with them, and usage is billed to that account. Your API key is stored encrypted and is never placed inside the workspace where the video is made.</p>
    </>
  )],
  ["sharing", "When we share information", (
    <>
      <p>We don't sell or rent personal information. We share it only:</p>
      <ul>
        <li>With service providers who help us run RinDrow (hosting, payments by Stripe, AI processing, email), under contracts that limit their use of your data.</li>
        <li>With the platforms you connect, when you publish to them. Their own privacy policies then apply to what you post.</li>
        <li>When required by law, or to protect the rights, safety and security of our users, the public or RinDrow.</li>
        <li>As part of a merger, acquisition or sale of assets, in which case we'll tell you before your information becomes subject to a different policy.</li>
      </ul>
    </>
  )],
  ["platforms", "YouTube, Google, TikTok and Meta", (
    <>
      <p>RinDrow uses the YouTube API Services to upload videos you choose, set their thumbnails, read your channel's name, and read back the view, like and comment counts (and, if you allow it, average watch time from YouTube Analytics) of the videos RinDrow posted for you, so the Results page can show you what works. We only read numbers for videos RinDrow posted. We refresh them every few hours, never keep them more than 30 days without a refresh, and delete them when you disconnect the channel. We don't share YouTube data with anyone or use it for advertising. By connecting YouTube you also agree to the <a className="font-semibold text-clay-600 hover:underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a>, and Google's handling of your data is described in the <a className="font-semibold text-clay-600 hover:underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>.</p>
      <p>You can disconnect any channel at any time from Channels in RinDrow, which deletes the stored tokens. You can also revoke RinDrow's access from your Google account's <a className="font-semibold text-clay-600 hover:underline" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">security settings</a>, or from your TikTok, Instagram or Facebook app settings.</p>
    </>
  )],
  ["retention", "How long we keep information", (
    <ul>
      <li><b>Guest projects</b> are deleted automatically after 24 hours.</li>
      <li><b>Account projects</b> stay until you delete them. Deleting a project removes its video and everything made from it.</li>
      <li><b>Product analytics events</b> are kept for up to 13 months, then deleted automatically.</li>
      <li><b>Deleting your account</b> (Settings, then Delete account) permanently removes your projects, clips, connected channels and scheduled posts.</li>
      <li>We may keep limited records longer where the law requires it (for example, billing records for tax purposes) or to resolve disputes.</li>
    </ul>
  )],
  ["metadata", "Metadata in your exports", (
    <p>By default, files you export from RinDrow have the source file's metadata removed (such as device, location, dates and tags). You can choose to keep it in a project's options.</p>
  )],
  ["cookies", "Cookies", (
    <p>We use essential cookies to keep you signed in, protect your account and keep guest projects for 24 hours. First-party analytics are on by default and stop if you choose Essential only. You can change your choice at any time in <button type="button" onClick={openCookieSettings} className="font-semibold text-clay-600 underline-offset-4 hover:underline">Cookie settings</button>.</p>
  )],
  ["security", "Security", (
    <p>We protect your information with encrypted connections (HTTPS), hashed passwords, encrypted storage of platform tokens and secrets, secure session cookies, and strict access controls. No system is perfectly secure, so please use a strong, unique password and tell us right away if you suspect unauthorized access.</p>
  )],
  ["rights", "Your rights and choices", (
    <>
      <p>Depending on where you live (including under the GDPR, UK GDPR, the Nigeria Data Protection Act and US state laws such as the CCPA), you may have the right to access, correct, delete or export your personal information, to object to or restrict certain processing, and to withdraw consent. Many of these you can do yourself in Settings. For anything else, contact us at <Contact />. We'll respond within the time the law requires and won't discriminate against you for using your rights.</p>
      <p>If you're in the EEA or UK, you also have the right to complain to your local data protection authority.</p>
    </>
  )],
  ["transfers", "International transfers", (
    <p>We and our service providers may process information in countries other than yours. Where required, we use appropriate safeguards such as standard contractual clauses.</p>
  )],
  ["children", "Children", (
    <p>RinDrow isn't for children under 13 (or under 16 in the EEA and UK). We don't knowingly collect their information. If you believe a child has given us personal information, contact us and we'll delete it.</p>
  )],
  ["changes", "Changes to this policy", (
    <p>We may update this policy as the Service changes. If the changes are significant we'll notify you in the app or by email before they take effect. The date at the top shows when it was last updated.</p>
  )],
  ["contact", "Contact us", (
    <p>Questions or requests about privacy: <Contact />.{ADDRESS ? <> Post: {ENTITY}, {ADDRESS}.</> : null}</p>
  )],
];

const TERMS = [
  ["agreement", "Agreement", (
    <p>These Terms of Service ("Terms") are an agreement between you and {ENTITY} for your use of RinDrow (the "Service"). By using the Service you agree to these Terms and to our <a href="/privacy" className="font-semibold text-clay-600 hover:underline">Privacy Policy</a>. If you use RinDrow for an organization, you confirm you're authorized to accept these Terms for it.</p>
  )],
  ["account", "Your account", (
    <ul>
      <li>You must be at least 13 (16 in the EEA and UK) and able to form a binding contract.</li>
      <li>Give accurate information, keep your password secure, and tell us about any unauthorized use. You're responsible for activity on your account.</li>
      <li>Guests can try the Service without an account. Guest projects are deleted after 24 hours.</li>
    </ul>
  )],
  ["content", "Your content and rights", (
    <>
      <p>You keep all rights to the videos you upload and the clips you make. You give us a limited license to host, process, copy and transform your content only to provide the Service to you, including publishing to channels you connect when you ask us to.</p>
      <p><b>You're responsible for your content.</b> Only upload, link, edit and publish content that you own or have permission to use, and that doesn't infringe anyone's copyright, trademark, privacy or other rights. Features such as metadata removal are provided for privacy and clean exports, not to hide ownership of someone else's work.</p>
    </>
  )],
  ["acceptable", "Acceptable use", (
    <>
      <p>You agree not to use the Service to:</p>
      <ul>
        <li>infringe intellectual property or other rights, or remove copyright notices or rights-management information from works you don't own;</li>
        <li>upload or publish illegal, harmful, hateful, harassing or sexually explicit content involving minors, or content that violates the rules of the platforms you publish to;</li>
        <li>impersonate others, mislead viewers, or publish spam;</li>
        <li>break, overload, scrape or reverse engineer the Service, get around plan limits or security, or access other users' data;</li>
        <li>break any law or regulation.</li>
      </ul>
      <p>We may remove content or suspend accounts that break these rules.</p>
    </>
  )],
  ["copyright", "Copyright complaints", (
    <p>We respect intellectual property. If you believe content on RinDrow infringes your copyright, send a notice to <Contact /> with: your contact details, the work you say is infringed, where the material is on our Service, a statement that you believe in good faith the use isn't authorized, a statement that your notice is accurate and that you're the owner or authorized to act for the owner, and your signature. We'll act on valid notices and may close the accounts of repeat infringers.</p>
  )],
  ["platforms", "Third-party platforms", (
    <p>Publishing to YouTube, TikTok, Instagram or Facebook is subject to those platforms' own terms and policies, which you agree to follow. We aren't responsible for their availability, decisions (such as removing a video or limiting reach) or changes to their services.</p>
  )],
  ["plans", "Plans, billing and cancellation", (
    <ul>
      <li>Paid plans are billed in advance through Stripe and renew automatically until you cancel.</li>
      <li>You can cancel at any time from Plan and billing. Your plan stays active until the end of the period you paid for.</li>
      <li>Except where required by law, payments aren't refundable.</li>
      <li>We may change prices with advance notice. Changes apply from your next billing period.</li>
    </ul>
  )],
  ["ai", "AI features", (
    <p>AI features such as moment ranking, titles and caption translation can make mistakes. Review clips, titles, captions and translations before you publish them.</p>
  )],
  ["availability", "Changes and availability", (
    <p>We're always improving RinDrow and may add, change or remove features. We aim for high availability but don't guarantee the Service will be uninterrupted or error-free. Keep your own copies of important videos.</p>
  )],
  ["termination", "Suspension and termination", (
    <p>You can stop using the Service and delete your account at any time. We may suspend or end your access if you break these Terms, if required by law, or to protect users or the Service. Sections that by their nature should survive termination will survive.</p>
  )],
  ["disclaimers", "Disclaimers", (
    <p>The Service is provided "as is" and "as available". To the fullest extent the law allows, we disclaim all warranties, express or implied, including merchantability, fitness for a particular purpose and non-infringement.</p>
  )],
  ["liability", "Limitation of liability", (
    <p>To the fullest extent the law allows, {ENTITY} isn't liable for any indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or goodwill. Our total liability for any claim relating to the Service is limited to the greater of the amount you paid us in the 12 months before the claim or USD $50. Some jurisdictions don't allow these limits, so they may not apply to you.</p>
  )],
  ["indemnity", "Indemnity", (
    <p>You agree to defend and indemnify {ENTITY} against claims, damages and costs (including reasonable legal fees) arising from your content, your use of the Service, or your breach of these Terms or of anyone's rights.</p>
  )],
  ["law", "Governing law", (
    <p>{JURISDICTION
      ? <>These Terms are governed by the laws of {JURISDICTION}, without regard to conflict-of-law rules. Disputes will be resolved in the courts of that jurisdiction, unless the law where you live gives you the right to bring a claim there.</>
      : <>These Terms are governed by the laws of the jurisdiction where {ENTITY} is established, without regard to conflict-of-law rules, unless the law where you live gives you the right to bring a claim there.</>}</p>
  )],
  ["open-source", "Open-source software", (
    <>
      <p>RinDrow is built with open-source software. We're grateful to its authors. Each component remains under its own licence, which applies to that component only:</p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>video-explainer by Peter Yang: MIT License (explainer videos).</li>
        <li>HyperFrames by HeyGen: Apache License 2.0 (rendering animated scenes to video).</li>
        <li>FFmpeg: LGPL or GPL, depending on the build (video and audio processing).</li>
        <li>Whisper models and faster-whisper: MIT License (speech transcription).</li>
        <li>yt-dlp: The Unlicense (downloading videos from links you provide).</li>
        <li>Inter typeface by Rasmus Andersson: SIL Open Font License 1.1.</li>
      </ul>
      <p className="mt-3">Licence texts are available on each project's website, and on request: <Contact />.</p>
    </>
  )],
  ["changes", "Changes to these Terms", (
    <p>We may update these Terms. If a change is significant we'll notify you in the app or by email before it takes effect. Continuing to use the Service after that means you accept the updated Terms.</p>
  )],
  ["contact", "Contact", (
    <p>Questions about these Terms: <Contact />.{ADDRESS ? <> Post: {ENTITY}, {ADDRESS}.</> : null}</p>
  )],
];

export default function LegalView({ doc = "privacy" }) {
  const isPrivacy = doc === "privacy";
  const sections = isPrivacy ? PRIVACY : TERMS;
  const [active, setActive] = useState(sections[0][0]);

  useEffect(() => {
    const prev = document.title;
    document.title = `${isPrivacy ? "Privacy Policy" : "Terms of Service"} · RinDrow`;
    window.scrollTo({ top: 0 });
    return () => { document.title = prev; };
  }, [isPrivacy]);

  // Highlight the section in view.
  useEffect(() => {
    const els = sections.map(([id]) => document.getElementById(`legal-${id}`)).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.id.replace("legal-", ""));
    }, { rootMargin: "-20% 0px -65% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  const jump = useMemo(() => (id) => {
    document.getElementById(`legal-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="pb-24">
      <section className="landing-dark relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_15%_0%,rgba(108,71,255,0.4),transparent_70%),radial-gradient(40%_60%_at_95%_20%,rgba(255,45,122,0.22),transparent_70%)]" />
        <div className="wrap relative py-14 sm:py-20">
          <div className="inline-flex rounded-full border border-white/15 bg-white/5 p-1 text-sm font-bold">
            <a href="/privacy" className={`rounded-full px-4 py-1.5 transition ${isPrivacy ? "bg-white text-ink" : "text-cream-100/70 hover:text-cream-50"}`}>Privacy</a>
            <a href="/terms" className={`rounded-full px-4 py-1.5 transition ${!isPrivacy ? "bg-white text-ink" : "text-cream-100/70 hover:text-cream-50"}`}>Terms</a>
          </div>
          <h1 className="mt-6 font-hero text-4xl font-extrabold tracking-tight text-cream-50 sm:text-6xl">{isPrivacy ? "Privacy Policy" : "Terms of Service"}</h1>
          <p className="mt-4 max-w-2xl text-cream-100/70">
            {isPrivacy
              ? "What we collect, why, and the control you have over it. Written to be read, not skimmed past."
              : "The rules for using RinDrow, in plain language."}
          </p>
          <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-cream-100/45">Last updated {UPDATED}</p>
        </div>
      </section>

      <div className="wrap mt-10 grid gap-10 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-line bg-white p-3 shadow-soft">
            <p className="px-3 pb-2 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-ink-400">On this page</p>
            {sections.map(([id, title]) => (
              <button key={id} type="button" onClick={() => jump(id)}
                className={`block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${active === id ? "bg-clay-100 text-clay-600" : "text-ink-500 hover:bg-cream-100 hover:text-ink"}`}>
                {title}
              </button>
            ))}
          </div>
        </nav>
        <article className="legal max-w-3xl">
          {sections.map(([id, title, body], i) => (
            <section key={id} id={`legal-${id}`} className="scroll-mt-24 border-b border-line py-7 first:pt-0 last:border-0">
              <h2 className="flex items-baseline gap-3 font-display text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                <span className="text-sm font-bold tabular-nums text-clay">{String(i + 1).padStart(2, "0")}</span>{title}
              </h2>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-600">{body}</div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
