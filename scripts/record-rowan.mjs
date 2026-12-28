#!/usr/bin/env node
// Records Master Rowan's lines with ElevenLabs and writes v2/audio/rowan/*.mp3
// plus manifest.js. The lines come from the game's own modules, so they can't
// drift: edit a line there, run this again, and only the new words are recorded.
//
//   node scripts/record-rowan.mjs            the line list and character count; sends nothing
//   node scripts/record-rowan.mjs --record   record what is missing (costs credits)
//   … --record --max 500                     refuse to send more than 500 characters (default 1000)
//   … --record --first 2                     only the first two missing takes, as a trial
//   … --record --redo "Trust, but check."    record this line again
//   node scripts/record-rowan.mjs --build    cut the mp3s again from the kept originals, free
//
// Needs ffmpeg, and ELEVENLABS_API_KEY in the environment or in the repo's
// .env (gitignored). The key is only used here, never printed, and never
// reaches the game. The player's name is never sent: that line is recorded
// without it. Originals are kept in dist/rowan-originals (gitignored).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { BEATS } from "../v2/ui/cutscene.js";
import { HANDOFFS } from "../v2/levels/wizard.js";
import { DISHES, verdict, jamVerdict } from "../v2/engine/stew.js";
import { nameless, phrases } from "../v2/audio/rowan.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "v2/audio/rowan");
const RAW = process.env.ROWAN_ORIGINALS || path.join(ROOT, "dist/rowan-originals");
const VOICE = "JBFqnCBsd6RMkjVDRZzb"; // George, the same voice as the trailer
const MODEL = "eleven_v4";
const SETTINGS = { stability: 0.5, similarity_boost: 0.8, speed: 1.1 };
const TAG = "[warm, dry]";
const RATE = 44100;
const LEVEL = 0.1;  // loudness every take is set to: RMS of the speech, -20 dBFS
const PEAK = 0.8;   // and no peak above this

// ---- what he says ----
// Each job is one request: a carrier text, and the pieces to cut from it.
// A piece: { key (the manifest's text), say (its words in the carrier), part }.
export function jobs() {
  const lines = (...texts) => ({ say: texts.map(nameless).join(" "), pieces: texts.map((t) => ({ key: t, say: nameless(t) })) });
  const list = [...BEATS.map((b) => lines(b.text)), lines(...Object.values(HANDOFFS).filter((x) => !x.note).map((x) => x.line))];
  // The verdicts with nothing missing, whole.
  const full = DISHES.length, short = DISHES.filter((d) => !d.optional).length;
  list.push(lines(...[short, full].flatMap((kinds) => [5, 4].map((bowls) => verdict(bowls, kinds, [])))));

  // The others by phrase, a few to a request, spoken inside whole sentences so they sound like them.
  const fake = (k) => Array.from({ length: k }, () => ({ name: "x" }));
  const count = (k) => phrases(verdict(1, 0, fake(k + 1))).at(-1); // "and two more."
  const D = DISHES;
  const oneJam = jamVerdict([]);
  const without = (d) => jamVerdict([d]).slice(oneJam.length + 1); // "No basil either."
  const noX = (d, k) => jamVerdict([d, ...fake(k)]).slice(oneJam.length + 1); // "No basil, and two more."
  const missed = (list_) => phrases(verdict(5, 0, list_)).slice(1); // after "A good pot."
  const lead = (bowls, k) => phrases(verdict(bowls, 0, fake(k)))[0];
  const groups = [];
  groups.push([[lead(5, 1)], [lead(5, 2)], [lead(1, 3)], [oneJam]]);
  // "I missed the carrots, | and three more.": every dish, carrying every count
  groups.push(D.map((d, i) => { const k = 2 + (i % (full - 2)); return [missed([d, d, d])[0], count(k)]; }));
  // "I missed the carrots.", then "… | and the basil."
  groups.push(D.map((d) => missed([d])));
  groups.push(D.slice(1).map((d) => [missed([D[0], d])[1]]));
  // the hedge-berry jam
  const J = D.filter((d) => d.id !== "blueberry");
  groups.push(J.map((d) => [without(d)]));
  groups.push(J.map((d, i) => (i === 0 ? phrases(noX(d, 1)) : [phrases(noX(d, 2))[0]])));
  for (const g of groups) {
    const pieces = [];
    const say = g.map((bits) => {
      for (const b of bits) if (!pieces.some((p) => p.key === b)) pieces.push({ key: b, say: b, part: true });
      const s = bits.join(bits.length > 1 && bits[1].startsWith("and ") ? ", " : " ");
      return /[.!?]$/.test(s) ? s : `${s},`;
    }).join(" ");
    list.push({ say, pieces });
  }
  return list;
}
const idOf = (job) => `${job.pieces[0].key.toLowerCase().replace(/\{name\}/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28).replace(/-$/, "")}-${createHash("sha1").update(job.say).digest("hex").slice(0, 6)}`;
const slug = (key) => idOf({ pieces: [{ key }], say: nameless(key) });

// ---- ElevenLabs ----
function key() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  const m = /^ELEVENLABS_API_KEY=["']?([^"'\s]+)/m.exec(readFileSync(path.join(ROOT, ".env"), "utf8"));
  if (!m) throw new Error("ELEVENLABS_API_KEY is not set");
  return m[1];
}
async function api(route, body) {
  const res = await fetch(`https://api.elevenlabs.io/v1/${route}`, {
    method: body ? "POST" : "GET", headers: { "xi-api-key": key(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}
const used = async () => { const s = await api("user/subscription"); return { used: s.character_count, left: s.character_limit - s.character_count }; };
async function record(job) {
  const d = await api(`text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, { text: `${TAG} ${job.say}`, model_id: MODEL, voice_settings: SETTINGS });
  writeFileSync(path.join(RAW, `${idOf(job)}.mp3`), Buffer.from(d.audio_base64, "base64"));
  writeFileSync(path.join(RAW, `${idOf(job)}.json`), JSON.stringify({ say: job.say, alignment: d.alignment }));
}

// ---- cutting ----
const pcm = (file) => { const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer, b.byteOffset, b.length >> 2); };
const W = Math.round(RATE * 0.01); // 10 ms windows
function windows(x) {
  const out = [];
  for (let i = 0; i + W <= x.length; i += W) { let s = 0; for (let j = i; j < i + W; j++) s += x[j] * x[j]; out.push(Math.sqrt(s / W)); }
  return out;
}
// RMS of the speech itself: windows within 25 dB of the loudest.
function speechLevel(x) {
  const w = windows(x), floor = Math.max(...w) * 10 ** (-25 / 20), loud = w.filter((v) => v > floor);
  return Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / loud.length);
}
// Where each piece sits in its take: from the letters' times, then the quietest moment between two pieces.
function cut(job, x, alignment) {
  const chars = alignment.characters.join(""), from = alignment.character_start_times_seconds, to = alignment.character_end_times_seconds;
  const w = windows(x);
  const spans = [];
  let at = chars.indexOf("]") + 1;
  for (const p of job.pieces) {
    const i = chars.indexOf(p.say, at);
    if (i < 0) throw new Error(`"${p.say}" is not in its take, in order`);
    at = i + p.say.length;
    spans.push([from[i], to[at - 1], i, at]);
  }
  const quietest = (a, b) => {
    const lo = Math.max(0, Math.floor(a * 100)), hi = Math.min(w.length - 3, Math.ceil(b * 100));
    let best = lo, low = Infinity;
    for (let i = lo; i <= hi; i++) { const v = (w[i - 1] || 0) + w[i] + w[i + 1]; if (v < low) { low = v; best = i; } }
    return best / 100;
  };
  // the edge between a piece and whatever is spoken around it
  const edge = (i) => { // i: index of a char that starts something spoken after a pause
    const prev = i - 1;
    return quietest(from[prev > 0 ? prev - 1 : 0] , from[i] + 0.04);
  };
  return job.pieces.map((p, k) => {
    const [, , i, end] = spans[k];
    const start = i <= chars.indexOf("]") + 2 ? 0 : edge(i);
    const next = chars.slice(end).search(/[A-Za-z]/);
    const stop = next < 0 ? x.length / RATE : edge(end + next);
    return trim(x.subarray(Math.round(start * RATE), Math.round(stop * RATE)));
  });
}
// Leaves 20 ms before the first sound and 60 ms after the last, with short fades.
function trim(x) {
  const w = windows(x), floor = Math.max(...w) * 10 ** (-38 / 20);
  const a = Math.max(0, w.findIndex((v) => v > floor) - 2) * W, b = Math.min(x.length, (w.findLastIndex((v) => v > floor) + 7) * W);
  const y = Float32Array.from(x.subarray(a, b)), f = Math.round(RATE * 0.008);
  for (let i = 0; i < f; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; }
  return y;
}
// No long pauses: a quiet stretch inside a line keeps at most PAUSE seconds (cut from its middle, crossfaded).
const PAUSE = 0.36;
function tighten(x) {
  const w = windows(x), floor = Math.max(...w) * 10 ** (-32 / 20), f = Math.round(RATE * 0.01);
  const keep = [];
  let from = 0;
  for (let i = 0; i < w.length;) {
    let j = i;
    while (j < w.length && w[j] <= floor) j++;
    if (i > 0 && j < w.length && (j - i) * W > PAUSE * RATE) {
      const half = Math.round((PAUSE * RATE) / 2);
      keep.push(x.subarray(from, i * W + half));
      from = j * W - half;
    }
    i = j + 1;
  }
  keep.push(x.subarray(from));
  const y = new Float32Array(keep.reduce((s, k) => s + k.length, 0) - f * (keep.length - 1));
  let o = 0;
  keep.forEach((k, n) => {
    k.forEach((v, i) => {
      const up = n > 0 && i < f ? i / f : 1, down = n < keep.length - 1 && i >= k.length - f ? (k.length - i) / f : 1;
      y[o + i] += v * up * down;
    });
    o += k.length - f;
  });
  return y;
}
function encode(x, file) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "64k", file], { input: Buffer.from(x.buffer, x.byteOffset, x.byteLength) });
}
function build(list) {
  const takes = {};
  for (const job of list) {
    const raw = path.join(RAW, `${idOf(job)}`);
    if (!existsSync(`${raw}.mp3`)) continue;
    const x = pcm(`${raw}.mp3`);
    const cuts = cut(job, x, JSON.parse(readFileSync(`${raw}.json`, "utf8")).alignment).map(tighten);
    // Lines are set to the same level. Phrases from one take keep some of their
    // natural rise and fall (EVEN: 1 = all alike), so a joined verdict sounds like one sentence.
    const all = new Float32Array(cuts.reduce((s, c) => s + c.length, 0));
    let o = 0; for (const c of cuts) { all.set(c, o); o += c.length; }
    const whole = speechLevel(all);
    job.pieces.forEach((p, i) => {
      if (takes[p.key]) return;
      const EVEN = p.part ? 0.7 : 1;
      const gain = (LEVEL / whole) * (whole / speechLevel(cuts[i])) ** EVEN;
      // Only a stray peak is rounded off (tanh above the knee), so nothing clips.
      const knee = PEAK * 0.75, room = PEAK - knee;
      const y = cuts[i].map((v) => { const g = v * gain, a = Math.abs(g); return a <= knee ? g : Math.sign(g) * (knee + room * Math.tanh((a - knee) / room)); });
      const file = `${slug(p.key)}.mp3`;
      encode(y, path.join(OUT, file));
      takes[p.key] = { file, s: +(y.length / RATE).toFixed(2), ...(p.part ? { part: true } : {}) };
    });
  }
  return takes;
}

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
async function main() {
  const { TAKES } = await import("../v2/audio/rowan/manifest.js").catch(() => ({ TAKES: {} }));
  const list = jobs();
  const redo = opt("--redo");
  if (redo && !list.some((j) => j.pieces.some((p) => p.key === redo))) throw new Error(`No line or phrase is "${redo}"`);
  mkdirSync(OUT, { recursive: true }); mkdirSync(RAW, { recursive: true });
  const done = (j) => j.pieces.every((p) => TAKES[p.key] && existsSync(path.join(OUT, TAKES[p.key].file)));
  const kept = (j) => existsSync(path.join(RAW, `${idOf(j)}.mp3`));
  let todo = list.filter((j) => j.pieces.some((p) => p.key === redo) || !(done(j) || kept(j)));
  if (opt("--first")) todo = todo.slice(0, Number(opt("--first")));
  const cost = (l) => l.reduce((s, j) => s + TAG.length + 1 + j.say.length, 0);
  for (const j of list) console.log(`${todo.includes(j) ? "to record" : "recorded "}  ${String(j.say.length).padStart(3)}  ${j.say}`);
  console.log(`\n${list.length} takes, ${cost(list)} characters in all; to record now: ${todo.length}, ${cost(todo)} characters`);
  if (args.includes("--record") && todo.length) {
    const max = Number(opt("--max") || 1000);
    if (cost(todo) > max) throw new Error(`That is over --max ${max}: nothing was sent`);
    const before = await used();
    const queue = [...todo];
    const worker = async () => { for (let j; (j = queue.shift());) { await record(j); console.log(`ok  ${j.say.slice(0, 60)}`); } };
    await Promise.all([worker(), worker()]); // the plan allows two at once
    const after = await used();
    console.log(`credits used: ${after.used - before.used}, left: ${after.left}`);
  }
  if (!args.includes("--record") && !args.includes("--build")) return;
  // A take whose original isn't on this machine stays as it is in the repo.
  const wanted = new Set(list.flatMap((j) => j.pieces.map((p) => p.key)));
  const kept_ = Object.fromEntries(Object.entries(TAKES).filter(([k, t]) => wanted.has(k) && existsSync(path.join(OUT, t.file))));
  const takes = { ...kept_, ...build(list) };
  const rows = [...wanted].filter((k) => takes[k]).map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(takes[k])},`);
  writeFileSync(path.join(OUT, "manifest.js"), `// Made by scripts/record-rowan.mjs. Don't edit: change the line in the game, then run it again.\n// text → { file, s: seconds, part: a phrase of the dinner verdict } (how it is matched: ../rowan.js)\nexport const TAKES = {\n${rows.join("\n")}\n};\n`);
  const files = new Set(Object.values(takes).map((t) => t.file));
  const old = readdirSync(OUT).filter((f) => f.endsWith(".mp3") && !files.has(f));
  console.log(`${files.size} files, ${rows.length} of ${wanted.size} lines and phrases${old.length ? `\nno longer used, delete by hand: ${old.join(" ")}` : ""}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
