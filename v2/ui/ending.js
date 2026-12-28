// The ending: Master Rowan's stew dinner first (ui/stew-dinner.js: what the
// garden grew, and his rating), then the complete AI field guide (CRT), with
// a copyable text version of the guide.
import { h, focusFirst, announce } from "./dom.js";
import { blockText } from "./block-type.js";
import { transferExercise } from "./transfer.js";
import { stewDinner, SERVE } from "./stew-dinner.js";
import { sfx, voice, preloadVoice, voiceLength } from "../audio/index.js";

const CAUGHT = "✓";
const FOOLED = "✗";

// The guide card saved for a level (first-play result), if any.
function cardFor(progress, id) {
  return (progress?.guide || []).find((c) => c.levelId === id) || null;
}

// Levels in map order that have been played, with their card and record.
function entries(progress, map, levels) {
  return map
    .map((m) => ({ meta: m, level: levels[m.id], record: progress?.levels?.[m.id], card: cardFor(progress, m.id) }))
    .filter((e) => e.level && e.record);
}

function wasFooled(entry) {
  if (entry.card && typeof entry.card.fooled === "boolean") return entry.card.fooled;
  return Boolean(entry.record?.fooled);
}

// Plain text of the field guide, for sharing. Unplayed levels are left out.
export function shareText(progress, map, levels, url) {
  const played = entries(progress, map, levels);
  const caught = played.filter((e) => !wasFooled(e)).length;
  const lines = played.map((e) => {
    const fooled = wasFooled(e);
    const tip = e.level.reveal.tip || e.card?.tip;
    return `${fooled ? FOOLED : CAUGHT} ${e.level.reveal.flaw}${fooled ? " (fooled me)" : ""}: ${tip}`;
  });
  return [
    "My AI field guide from Driftwood",
    `I caught ${caught} of ${map.length} AI flaws.`,
    "",
    ...lines,
    "",
    `Play it: ${url}`,
  ].join("\n");
}

// The share link: this page's folder, with any query dropped.
export function shareUrl(href) {
  try { return new URL("./", href).href; } catch { return href; }
}

function guideCard(entry) {
  const fooled = wasFooled(entry);
  const r = entry.level.reveal;
  return h("li", { class: `guide__card ending__card ${fooled ? "ending__card--fooled" : "ending__card--caught"}` },
    h("p", { class: "crt__kicker" }, `${entry.meta.helper} · level ${entry.meta.number}`),
    h("h3", {}, r.flaw),
    r.flawGloss ? h("p", { class: "ending__gloss" }, r.flawGloss) : null,
    h("p", { class: "ending__why" }, r.body),
    h("p", { class: "ending__tip" }, r.tip || entry.card?.tip),
    r.realWorld ? h("p", { class: "ending__where" }, h("strong", {}, "Where you'll meet it: "), r.realWorld) : null,
    h("p", { class: "ending__badge" }, fooled ? "It fooled you" : "You caught it"));
}

// Copies text; resolves true on success, false when the clipboard is missing or refused.
async function copyText(text, clipboard) {
  if (!clipboard?.writeText) return false;
  try { await clipboard.writeText(text); return true; } catch { return false; }
}

// When the first rating bowl sounds, in s after Rowan starts: once his
// recorded verdict is over (0 s: blips or no sound).
export const bowlsAt = (length) => Math.max(1.4, length ? length + 0.25 : 0);

export function renderEnding(root, { progress, map, levels, onBack, name = "friend", href = location.href, clipboard = navigator.clipboard }) {
  const played = entries(progress, map, levels);
  const caught = played.filter((e) => !wasFooled(e)).length;
  const stars = played.reduce((sum, e) => sum + (e.record.stars || 0), 0);
  const text = shareText(progress, map, levels, shareUrl(href));

  const status = h("p", { class: "ending__status", role: "status", "aria-live": "polite" });
  const fallback = h("div", { class: "ending__fallback", hidden: true });
  const copyBtn = h("button", { class: "btn btn--crt btn--gold", onclick: async () => {
    const ok = await copyText(text, clipboard);
    if (ok) {
      status.textContent = "Copied. Paste it anywhere.";
      fallback.hidden = true;
      announce("Copied. Paste it anywhere.");
      return;
    }
    status.textContent = "";
    const area = h("textarea", { class: "ending__text", readonly: true, rows: Math.min(12, text.split("\n").length + 1), "aria-label": "Your field guide as text" }, text);
    fallback.replaceChildren(area, h("p", { class: "ending__hint" }, "Press Ctrl+C / ⌘C to copy."));
    fallback.hidden = false;
    area.focus();
    area.select();
    // Focus alone can leave most of the textarea below the fold on a landscape phone.
    if (typeof area.scrollIntoView === "function") area.scrollIntoView({ block: "center", behavior: "instant" });
    announce("Select the text and press Ctrl C or Command C to copy.");
  } }, "Copy my field guide");

  const garden = stewDinner({ progress, map, name, onDown: () => {
    const guide = document.getElementById("ending-guide");
    guide?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    guide?.focus({ preventScroll: true });
  } });
  root.replaceChildren(
    h("main", { class: "ending" },
      garden,
      transferExercise(),
      h("section", { class: "ending__guide", "aria-labelledby": "ending-guide" },
        h("h2", { class: "crt__title crt__title--small", id: "ending-guide", tabindex: -1 },
          blockText("AI FIELD GUIDE", { fill: "#fff6dc", shadow: "#c98a00", align: "left" })),
        h("p", { class: "crt__line ending__score" }, `You caught ${caught} of ${map.length} · ★ ${stars}/${map.length * 3}`),
        h("ul", { class: "guide__cards ending__cards" }, played.map(guideCard)),
        h("div", { class: "ending__share" },
          copyBtn,
          status,
          fallback),
        h("button", { class: "btn btn--crt", onclick: onBack }, "← Back to the garden"),
        h("p", { class: "ending__hint" }, "Rowan's voice: elevenlabs.io"))));
  focusFirst(root);
  // Sound: Rowan gives his verdict, then the rating bowls fill one by one.
  // He speaks once the meal is served (the reveal, ui/stew-dinner.js SERVE).
  const bowls = Number(garden.dataset.bowls) || 0;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const wait = calm ? 0 : SERVE.line;
  const line = garden.querySelector(".stew__say")?.textContent || "";
  preloadVoice("rowan", line);
  const bowlsFrom = wait + bowlsAt(voiceLength("rowan", line));
  let verdict = null;
  const speak = setTimeout(() => { verdict = voice("rowan", line); }, wait * 1000);
  const heard = Array.from({ length: 5 }, (_, i) => sfx(i < bowls ? "bowl" : "bowl-empty", { delay: bowlsFrom + i * 0.28, i }));
  return () => { clearTimeout(speak); verdict?.stop(); heard.forEach((x) => x.stop()); };
}
