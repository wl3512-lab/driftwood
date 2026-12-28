// Rowan's recorded voice: which file(s) speak a line. Pure, no DOM.
// The takes are made by scripts/record-rowan.mjs, which writes the manifest:
//   TAKES[text] = { file, s (seconds), part? }
// A line matches only on its exact words, so an edited line simply has no take
// (index.js then uses the blips) until the script records it again. {name} in a
// line stands for whatever the player is called: the take leaves the name out.
// The dinner verdict (engine/stew.js) has too many wordings to record one by
// one, so its phrases are takes (part: true), joined where he'd pause anyway.
import { TAKES } from "./rowan/manifest.js";

// The words he actually says for a line with the player's name in it.
export const nameless = (text) => text.replace(/,?\s*\{name\}/g, "");

// "A good pot. I missed the beans, and two more." →
// ["A good pot.", "I missed the beans", "and two more."]
export const phrases = (line) => line.replace(/\. (?=I missed |No )/g, ".|").replace(/,? (?=and )/g, "|").split("|");

const SENTENCE_GAP = 0.22; // s between two joined phrases, after a full stop
const PHRASE_GAP = 0.05;   // and inside a sentence

const has = (takes, k) => Object.prototype.hasOwnProperty.call(takes, k);
function whole(text, takes) {
  if (has(takes, text) && !takes[text].part) return takes[text];
  for (const key of Object.keys(takes)) {
    const [before, after] = key.split("{name}");
    if (after == null) continue;
    if (text.length > before.length + after.length && text.startsWith(before) && text.endsWith(after)) return takes[key];
  }
  return null;
}

// recordingFor(text) → [{ file, s, gap }] in speaking order (gap: s of quiet after it), or null.
export function recordingFor(text, takes = TAKES) {
  if (!text) return null;
  const one = whole(text, takes);
  if (one) return [{ file: one.file, s: one.s, gap: 0 }];
  const bits = phrases(text);
  if (!bits.every((b) => has(takes, b) && takes[b].part)) return null;
  return bits.map((b, i) => ({ file: takes[b].file, s: takes[b].s, gap: i === bits.length - 1 ? 0 : b.endsWith(".") ? SENTENCE_GAP : PHRASE_GAP }));
}
// How long the recorded line lasts, in seconds (0: no recording).
export const recordedLength = (text) => (recordingFor(text) || []).reduce((sum, p) => sum + p.s + p.gap, 0);
