import { useEffect, useState } from "react";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { authApi, useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { Avatar, ROLE_LABEL } from "../components/UserMenu.jsx";
import { GoogleG } from "../components/PlatformIcon.jsx";
import { CheckIcon, CpuIcon, ExternalIcon, LockIcon, Spinner } from "../components/Icons.jsx";

function Section({ title, description, children, danger = false }) {
  return (
    <section className={`card grid gap-6 p-6 sm:p-8 lg:grid-cols-[280px_minmax(0,1fr)] ${danger ? "border-magenta/30" : ""}`}>
      <div>
        <h2 className={`font-display text-lg font-bold ${danger ? "text-magenta" : ""}`}>{title}</h2>
        <p className="mt-1 text-sm text-ink-500">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function useAction() {
  const [state, setState] = useState({ busy: false, error: null, ok: null });
  const run = async (fn, okMsg) => {
    setState({ busy: true, error: null, ok: null });
    try {
      await fn();
      setState({ busy: false, error: null, ok: okMsg });
    } catch (e) {
      setState({ busy: false, error: e.message, ok: null });
    }
  };
  return [state, run];
}

function Feedback({ state }) {
  if (state.error) return <p className="mt-3 text-sm text-magenta">{state.error}</p>;
  if (state.ok) return <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-pine"><CheckIcon width="15" height="15" /> {state.ok}</p>;
  return null;
}

const AI_PROVIDERS = [
  { id: "anthropic", name: "Claude", by: "Anthropic", tile: "bg-[#D97757]", field: "anthropicKey",
    pitch: "Sharp judgement on which moments land, and punchy titles.", prefix: /^sk-ant-/, getKey: "https://console.anthropic.com/settings/keys" },
  { id: "gemini", name: "Gemini", by: "Google", tile: "bg-[#1A73E8]", field: "geminiKey",
    pitch: "Fast and low cost, great for long videos and many clips.", prefix: /^AIza/, getKey: "https://aistudio.google.com/apikey" },
];
const otherOf = (id) => (id === "anthropic" ? "gemini" : "anthropic");
const nameOf = (id) => AI_PROVIDERS.find((p) => p.id === id)?.name || id;

// Which kind of key was pasted, so a key in the wrong box can be moved.
const keyKind = (v) => AI_PROVIDERS.find((p) => p.prefix.test(v.trim()))?.id || null;

function AIKeysSection() {
  const [status, setStatus] = useState(null);
  const [preferred, setPreferred] = useState("anthropic");
  const [drafts, setDrafts] = useState({ anthropic: "", gemini: "" });
  const [open, setOpen] = useState({});
  const [action, run] = useAction();
  useEffect(() => {
    let alive = true;
    authApi.aiKeys().then((value) => {
      if (alive) { setStatus(value); setPreferred(value.preferred || "anthropic"); }
    }).catch((e) => { if (alive) run(async () => { throw e; }); });
    return () => { alive = false; };
  }, []);

  const info = (id) => status?.providers?.[id] || {};
  // A provider is usable if it has a saved key, a RinDrow key, or a key typed now.
  const usable = (id) => !!(info(id).configured || drafts[id].trim());
  const willUse = usable(preferred) ? preferred : usable(otherOf(preferred)) ? otherOf(preferred) : null;
  const backup = willUse && usable(otherOf(willUse)) ? otherOf(willUse) : null;
  const dirty = preferred !== (status?.preferred || "anthropic") || drafts.anthropic.trim() || drafts.gemini.trim();

  const save = () => run(async () => {
    const body = { preferred };
    for (const p of AI_PROVIDERS) if (drafts[p.id].trim()) body[p.field] = drafts[p.id].trim();
    const next = await authApi.saveAiKeys(body);
    setStatus(next);
    setDrafts({ anthropic: "", gemini: "" });
    setOpen({});
  }, "Saved. Your keys are encrypted.");
  const remove = (p) => run(async () => {
    setStatus(await authApi.saveAiKeys({ [p.field]: null }));
  }, "Key removed.");

  const chip = (id) => {
    const p = info(id);
    if (drafts[id].trim()) return ["New key, not saved yet", "border-honey/40 bg-honey/15 text-ink-600"];
    if (p.personal) return ["Your key", "border-pine/25 bg-pine-100 text-pine"];
    if (p.managed) return ["Included with RinDrow", "border-clay/25 bg-clay-100 text-clay-600"];
    return ["No key yet", "border-line bg-cream-100 text-ink-500"];
  };

  return (
    <Section title="AI providers" description="Pick the AI that ranks your moments and writes titles, descriptions, hashtags and translated subtitles. RinDrow switches between them automatically, so a busy or failing provider never stops your clips.">
      <div className="grid gap-4 sm:max-w-2xl">
        {/* what will actually happen on the next job */}
        {status && (
          <div className={`flex items-start gap-3 rounded-2xl px-4 py-3.5 ${willUse ? "bg-pine-100/70" : "bg-honey/15"}`} aria-live="polite">
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${willUse ? "bg-pine" : "bg-honey"}`} />
            <p className="text-sm leading-relaxed text-ink-600">
              {willUse ? (
                <><b className="text-ink">AI is on.</b> Your next video uses <b className="text-ink">{nameOf(willUse)}</b>
                  {willUse !== preferred && <> (your preferred {nameOf(preferred)} has no key yet)</>}
                  {backup ? <>, with {nameOf(backup)} as backup.</> : "."}</>
              ) : (
                <><b className="text-ink">AI is off.</b> Clips are still found from the transcript and video, but add a key to get AI ranking, titles and translations.</>
              )}
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Preferred AI provider">
          {AI_PROVIDERS.map((p) => {
            const on = preferred === p.id;
            const [label, tone] = chip(p.id);
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => setPreferred(p.id)}
                className={`relative rounded-2xl border p-4 text-left transition-colors ${on ? "border-clay bg-clay-100/40 ring-1 ring-clay" : "border-line bg-paper hover:border-clay/40"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className={`grid h-10 w-10 place-items-center rounded-xl text-white ${p.tile}`}><CpuIcon width="19" height="19" /></span>
                    <div><p className="font-display font-bold leading-tight">{p.name}</p><p className="text-xs text-ink-400">by {p.by}</p></div>
                  </div>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-clay bg-clay text-white" : "border-line"}`}>{on && <CheckIcon width="11" height="11" />}</span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-ink-500">{p.pitch}</p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${tone}`}>{label}</span>
                  {status?.active === p.id && !dirty && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-white">In use</span>}
                  {on && <span className="text-[11px] font-semibold text-clay-600">Preferred</span>}
                </div>
              </button>
            );
          })}
        </div>

        {/* own keys: optional when RinDrow includes one, so they stay folded away */}
        <div className="divide-y divide-line rounded-2xl border border-line bg-paper">
          {AI_PROVIDERS.map((p) => {
            const i = info(p.id);
            const expanded = open[p.id] ?? (!i.configured && preferred === p.id);
            const draft = drafts[p.id];
            const kind = draft.trim() ? keyKind(draft) : null;
            const misplaced = kind && kind !== p.id;
            return (
              <div key={p.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm">
                    <LockIcon width="13" height="13" className="text-ink-400" />
                    <span className="font-semibold text-ink">Your own {p.name} key</span>
                    <span className="text-ink-400">{i.personal ? "· saved" : "· optional"}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-bold">
                    {i.personal && (
                      <ConfirmAction title={`Remove your ${p.name} key?`} body="RinDrow's own key (if available) or your other key is used instead." confirmLabel="Remove"
                        disabled={action.busy} onConfirm={() => remove(p)} buttonClass="text-magenta hover:underline">Remove</ConfirmAction>
                    )}
                    <button type="button" className="text-clay-600 hover:underline" onClick={() => setOpen((o) => ({ ...o, [p.id]: !expanded }))} aria-expanded={expanded}>
                      {expanded ? "Hide" : i.personal ? "Replace key" : "Add key"}
                    </button>
                  </div>
                </div>
                {expanded && (
                  <div className="mt-3">
                    <input type="password" autoComplete="new-password" spellCheck="false" className="input py-3 font-mono text-[13px]" aria-label={`${p.name} API key`}
                      value={draft} onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                      placeholder={i.personal ? "Paste a new key to replace the saved one" : `Paste your ${p.name} API key`} />
                    {misplaced ? (
                      <p className="mt-2 text-xs text-ink-600">That looks like a {nameOf(kind)} key.{" "}
                        <button type="button" className="font-bold text-clay-600 hover:underline"
                          onClick={() => { setDrafts((d) => ({ ...d, [p.id]: "", [kind]: draft })); setOpen((o) => ({ ...o, [kind]: true })); }}>
                          Move it to {nameOf(kind)}
                        </button>
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-ink-400">
                        {i.managed && !i.personal ? "Optional: RinDrow already includes " + p.name + ". Your own key bills usage to your account instead. " : "The provider bills API usage to the key's owner. "}
                        <a href={p.getKey} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-bold text-clay-600 hover:underline">Get a {p.name} key <ExternalIcon width="11" height="11" /></a>
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-xs leading-relaxed text-ink-400">Keys are encrypted and only used from our server when an AI feature runs. Short transcript excerpts or subtitle text are sent to the provider in use. Processing credits apply as usual. Never share keys in chat or support messages.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary px-5 py-2.5 text-sm" type="button" onClick={save} disabled={action.busy || !dirty}>{action.busy && <Spinner width="16" height="16" />} Save AI settings</button>
          {dirty && !action.busy && <span className="text-xs text-ink-400">Unsaved changes</span>}
        </div>
        <Feedback state={action} />
      </div>
    </Section>
  );
}

// Narrator: the user's own ElevenLabs key for movie recaps. RinDrow never supplies one,
// so this is always billed by ElevenLabs to the user.
function VoiceKeySection() {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState("");
  const [action, run] = useAction();
  useEffect(() => {
    let alive = true;
    authApi.aiKeys().then((v) => { if (alive) setSaved(!!v.voice?.elevenlabs); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const save = () => run(async () => {
    const next = await authApi.saveAiKeys({ elevenlabsKey: draft.trim() });
    setSaved(!!next.voice?.elevenlabs); setDraft("");
    await authApi.voices();   // checks the key works and shows its voices
  }, "Saved. Your ElevenLabs voices now show in Movie recap.");
  const remove = () => run(async () => { const next = await authApi.saveAiKeys({ elevenlabsKey: null }); setSaved(!!next.voice?.elevenlabs); }, "Key removed.");
  return (
    <Section title="Narrator voice" description="Movie recaps use RinDrow's free narrators. Add your own ElevenLabs key to narrate with ElevenLabs voices, including voices you made or cloned there.">
      <div className="grid gap-3 sm:max-w-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2"><LockIcon width="13" height="13" className="text-ink-400" />
            <span className="font-semibold text-ink">Your ElevenLabs key</span><span className="text-ink-400">{saved ? "· saved" : "· optional"}</span></span>
          {saved && <ConfirmAction title="Remove your ElevenLabs key?" body="Recaps go back to RinDrow's free narrators." confirmLabel="Remove"
            disabled={action.busy} onConfirm={remove} buttonClass="text-xs font-bold text-magenta hover:underline">Remove</ConfirmAction>}
        </div>
        <input type="password" autoComplete="new-password" spellCheck="false" className="input py-3 font-mono text-[13px]" aria-label="ElevenLabs API key"
          value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={saved ? "Paste a new key to replace the saved one" : "Paste your ElevenLabs API key"} />
        <p className="text-xs leading-relaxed text-ink-400">ElevenLabs bills characters to your account (a 10-minute recap is about 9,000 characters). The script text is sent to ElevenLabs. If the key fails, the recap is still made with a free narrator.{" "}
          <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-bold text-clay-600 hover:underline">Get an ElevenLabs key <ExternalIcon width="11" height="11" /></a></p>
        <div><button className="btn-primary px-5 py-2.5 text-sm" type="button" onClick={save} disabled={action.busy || !draft.trim()}>{action.busy && <Spinner width="16" height="16" />} Save voice key</button></div>
        <Feedback state={action} />
      </div>
    </Section>
  );
}

// Access tokens: let an AI assistant (the RinDrow connector) or a script create and read projects.
function TokensSection() {
  const [tokens, setTokens] = useState(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState(null);
  const [copied, setCopied] = useState(false);
  const [action, run] = useAction();
  useEffect(() => { authApi.tokens().then((r) => setTokens(r.tokens || [])).catch(() => setTokens([])); }, []);
  const create = () => run(async () => {
    const t = await authApi.createToken(name.trim());
    setFresh(t); setName(""); setCopied(false);
    setTokens((await authApi.tokens()).tokens || []);
  });
  const revoke = (id) => run(async () => { setTokens((await authApi.revokeToken(id)).tokens || []); }, "Token revoked.");
  const config = fresh ? JSON.stringify({ mcpServers: { rindrow: { command: "node", args: ["/path/to/rindrow-mcp.mjs"],
    env: { RINDROW_URL: window.location.origin, RINDROW_TOKEN: fresh.token } } } }, null, 2) : "";
  const fmt = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "never");
  return (
    <Section title="Access tokens" description="Use RinDrow from an AI assistant such as Claude: ask it to make clips from a link and check on them. A token can only create and read your projects. It can't change settings, keys, billing or channels.">
      <div className="grid gap-3 sm:max-w-2xl">
        <div className="flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Claude on my laptop" aria-label="Token name" />
          <button className="btn-primary px-5 py-2.5 text-sm" type="button" onClick={create} disabled={action.busy}>{action.busy && <Spinner width="16" height="16" />} Create token</button>
        </div>
        {fresh && (
          <div className="grid gap-2 rounded-2xl bg-cream-100 p-4">
            <p className="text-sm font-semibold text-ink">Copy this token now. It won't be shown again.</p>
            <code className="break-all rounded-xl bg-paper px-3 py-2 font-mono text-[13px]">{fresh.token}</code>
            <p className="text-xs leading-relaxed text-ink-500">To connect Claude Desktop: <a className="font-bold text-clay-600 hover:underline" href="/api/connector/rindrow-mcp.mjs">download the RinDrow connector</a> (needs Node.js 18 or newer), then add this to Claude's settings file, with the path to where you saved it:</p>
            <pre className="overflow-x-auto rounded-xl bg-night p-3 text-[12px] leading-relaxed text-cream-100">{config}</pre>
            <div><button type="button" className="btn-ghost text-sm" onClick={() => { navigator.clipboard?.writeText(config); setCopied(true); }}>{copied ? "Copied" : "Copy settings"}</button></div>
          </div>
        )}
        {tokens && tokens.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-paper">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span><b className="text-ink">{t.name}</b> <span className="text-ink-400">· ends in {t.hint} · created {fmt(t.createdAt)} · last used {fmt(t.lastUsedAt)}</span></span>
                <ConfirmAction title={`Revoke "${t.name}"?`} body="Anything using this token stops working straight away." confirmLabel="Revoke"
                  disabled={action.busy} onConfirm={() => revoke(t.id)} buttonClass="text-xs font-bold text-magenta hover:underline">Revoke</ConfirmAction>
              </li>
            ))}
          </ul>
        )}
        <Feedback state={action} />
      </div>
    </Section>
  );
}

export default function SettingsView() {
  const { user } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [profile, runProfile] = useAction();
  const [pw, runPw] = useAction();
  const [sess, runSess] = useAction();
  const [del, runDel] = useAction();
  if (!user) return null;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 flex items-center gap-4">
        <Avatar name={user.name} size={56} />
        <div>
          <h1 className="page-title">Account settings</h1>
          <p className="mt-1 text-sm text-ink-500">
            {user.email} · <span className="font-semibold text-clay-600">{user.planLabel} plan</span> · {ROLE_LABEL[user.role]}
          </p>
        </div>
      </div>

      <div className="space-y-6">
        <Section title="Profile" description="How your name appears in RinDrow.">
          <form onSubmit={(e) => { e.preventDefault(); runProfile(() => authApi.updateProfile(name), "Saved"); }} className="grid gap-4 sm:max-w-md">
            <div><label className="label">Name</label><input className="input py-3" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label className="label">Email</label><input className="input py-3 text-ink-400" value={user.email} disabled /></div>
            <div><button className="btn-primary px-5 py-2.5 text-sm" disabled={profile.busy || name.trim() === user.name}>{profile.busy && <Spinner width="16" height="16" />} Save changes</button></div>
            <Feedback state={profile} />
          </form>
        </Section>

        <Section title="Password" description={user.hasPassword ? "Changing it signs you out on every other device." : "You sign in with Google. Add a password to also log in by email."}>
          <form onSubmit={(e) => { e.preventDefault(); runPw(async () => { await authApi.changePassword(current, next); setCurrent(""); setNext(""); }, "Password updated. Other devices were signed out."); }} className="grid gap-4 sm:max-w-md">
            {user.googleLinked && (
              <p className="flex items-center gap-2 rounded-xl border border-line bg-cream-50 px-3 py-2.5 text-sm text-ink-600"><GoogleG size={18} /> Google sign-in is linked</p>
            )}
            {user.hasPassword && (
              <div><label className="label">Current password</label><input type="password" autoComplete="current-password" className="input py-3" value={current} onChange={(e) => setCurrent(e.target.value)} /></div>
            )}
            <div><label className="label">New password</label><input type="password" autoComplete="new-password" className="input py-3" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" /></div>
            <div><button className="btn-primary px-5 py-2.5 text-sm" disabled={pw.busy || next.length < 8}>{pw.busy && <Spinner width="16" height="16" />} {user.hasPassword ? "Update password" : "Set password"}</button></div>
            <Feedback state={pw} />
          </form>
        </Section>

        <AIKeysSection />
        <VoiceKeySection />
        <TokensSection />

        <Section title="Sessions" description="Lost a device or signed in somewhere shared? Sign out everywhere, including here.">
          <button className="btn-ghost" disabled={sess.busy} onClick={() => runSess(async () => { await authApi.logoutAll(); navigate("/login"); }, "Signed out")}>
            {sess.busy && <Spinner width="16" height="16" />} Sign out of all devices
          </button>
          <Feedback state={sess} />
        </Section>

        <Section danger title="Delete account" description="Permanently deletes your projects, clips, connected channels and scheduled posts. This can't be undone.">
          <div className="grid gap-4 sm:max-w-md">
            <div>
              <label className="label">{user.hasPassword ? "Confirm with your password" : "Type your email to confirm"}</label>
              <input type={user.hasPassword ? "password" : "email"} className="input py-3" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <div>
              <ConfirmAction align="left" title="Delete your account for good?" body="Your projects, clips, brand kits and connected channels are deleted. This can't be undone."
                confirmLabel="Delete everything" cancelLabel="Keep my account" busy={del.busy} disabled={!confirm}
                onConfirm={() => runDel(async () => { await authApi.deleteAccount(user.hasPassword ? { password: confirm } : { email: confirm }); navigate("/"); }, "Deleted")}
                buttonClass="inline-flex items-center gap-2 rounded-full bg-magenta px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e8206a] disabled:opacity-50">
                Delete my account
              </ConfirmAction>
            </div>
            <Feedback state={del} />
          </div>
        </Section>
      </div>
    </div>
  );
}
