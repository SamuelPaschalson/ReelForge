// Recap Studio: the user's edits to a finished recap's script. Pure: script + edits in,
// the new script out (saved as recap/script.json, then the recap runs again reusing the
// transcript, the script and every sentence already voiced).
export const SHOTS = ["keep", "next", "stock"];
export const STUDIO_MAX_LINE = 400;

const clean = (t) => String(t ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, STUDIO_MAX_LINE);

/** What the Studio page shows: one row per narration line. */
export function studioView(script) {
  return (script?.lines || []).map((ln, i) => ({
    i, text: ln.text || "", card: ln.card || null, shot: SHOTS.includes(ln.shot) ? ln.shot : "keep",
    moment: (script.moments || []).find((m) => m.after_line === i)?.text || null,
  }));
}

/**
 * edits: [{ from: original line index, text, shot }] in the new order; lines left out are deleted.
 * Throws Error with a plain message when the edits can't be used.
 */
export function applyStudioEdits(script, edits) {
  const old = script?.lines || [];
  if (!Array.isArray(edits) || !edits.length) throw new Error("Keep at least one line.");
  if (edits.length > old.length) throw new Error("A line was added that wasn't in the recap. Edit the lines that are there.");
  const seen = new Set();
  const lines = [];
  const newIndex = new Map();
  for (const e of edits) {
    const from = Number(e?.from);
    if (!Number.isInteger(from) || from < 0 || from >= old.length || seen.has(from)) throw new Error("The edits don't match this recap. Reload the page and try again.");
    seen.add(from);
    const text = clean(e.text);
    if (text.length < 2) throw new Error(`Line ${lines.length + 1} is empty. Write something or delete the line.`);
    const shot = SHOTS.includes(e.shot) ? e.shot : "keep";
    const line = { ...old[from], text };
    if (shot === "keep") delete line.shot;
    else line.shot = shot;
    newIndex.set(from, lines.length);
    lines.push(line);
  }
  if (lines.length < 3 && old.length >= 3) throw new Error("A recap needs at least 3 lines.");
  // film moments follow their line; a deleted line takes its moment with it
  const moments = (script.moments || [])
    .filter((m) => newIndex.has(m.after_line))
    .map((m) => ({ ...m, after_line: newIndex.get(m.after_line) }))
    .sort((a, b) => a.after_line - b.after_line);
  const changed = lines.length !== old.length || lines.some((ln, i) => ln.text !== old[i]?.text || (ln.shot || "keep") !== (old[i]?.shot || "keep"))
    || edits.some((e, i) => Number(e.from) !== i);
  return { script: { ...script, lines, moments, edited: true }, changed };
}
