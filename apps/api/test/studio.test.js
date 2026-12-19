import { test } from "node:test";
import assert from "node:assert/strict";
import { applyStudioEdits, studioView } from "../src/studio.js";

const script = {
  title: "T", request: "abc", strength: "standard",
  lines: [{ text: "One.", beats: ["B1"] }, { text: "Two.", beats: ["B2"] }, { text: "Three.", beats: ["B3"] }, { text: "Four.", beats: ["B4"] }],
  moments: [{ after_line: 1, start: 10, end: 12, text: "Run!" }, { after_line: 3, start: 30, end: 31, text: "No." }],
};

test("edit, delete and reorder lines; moments follow their line", () => {
  const { script: s, changed } = applyStudioEdits(script, [
    { from: 0, text: "  One, again. " }, { from: 3, text: "Four.", shot: "stock" }, { from: 2, text: "Three.", shot: "next" },
  ]);
  assert.equal(changed, true);
  assert.deepEqual(s.lines.map((l) => l.text), ["One, again.", "Four.", "Three."]);
  assert.equal(s.lines[1].shot, "stock");
  assert.deepEqual(s.lines[0].beats, ["B1"]); // footage choice kept
  assert.deepEqual(s.moments.map((m) => [m.after_line, m.text]), [[1, "No."]]); // line 2 (with "Run!") was deleted
  assert.equal(s.request, "abc"); // the run reuses this script instead of writing a new one
  assert.equal(s.edited, true);
});

test("no change is spotted, and bad edits are refused with plain messages", () => {
  const same = script.lines.map((l, i) => ({ from: i, text: l.text }));
  assert.equal(applyStudioEdits(script, same).changed, false);
  assert.throws(() => applyStudioEdits(script, [{ from: 0, text: "x" }]), /empty/);
  assert.throws(() => applyStudioEdits(script, [{ from: 0, text: "One" }, { from: 0, text: "Two" }, { from: 1, text: "Three" }]), /don't match/);
  assert.throws(() => applyStudioEdits(script, [{ from: 0, text: "One" }, { from: 1, text: "Two" }]), /at least 3/);
  assert.throws(() => applyStudioEdits(script, []), /at least one/);
});

test("the Studio view lists lines with their film moment", () => {
  const v = studioView(script);
  assert.equal(v.length, 4);
  assert.equal(v[1].moment, "Run!");
  assert.equal(v[0].shot, "keep");
});
