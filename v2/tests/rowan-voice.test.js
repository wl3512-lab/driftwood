// Rowan's recorded voice (v2/audio/rowan.js + v2/audio/rowan/): each fixed line
// has a take, a line is never spoken with other words, and a missing or late
// take falls back to the blips, never both. Playback runs on a fake AudioContext.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BEATS, lineFor } from "../ui/cutscene.js";
import { HANDOFFS } from "../levels/wizard.js";
import { DISHES, verdict, jamVerdict } from "../engine/stew.js";
import { recordingFor, recordedLength, nameless } from "../audio/rowan.js";
import { TAKES } from "../audio/rowan/manifest.js";

const DIR = fileURLToPath(new URL("../audio/rowan/", import.meta.url));
const files = (text, takes) => recordingFor(text, takes)?.map((p) => p.file) ?? null;
const SAMPLE = {
  "Hello there.": { file: "hello.mp3", s: 1 },
  "Welcome, {name}. This is my garden.": { file: "welcome.mp3", s: 2 },
  "A good pot.": { file: "good.mp3", s: 1, part: true },
  "I missed the beans": { file: "beans.mp3", s: 1, part: true },
  "I missed the beans.": { file: "beans-end.mp3", s: 1, part: true },
  "and two more.": { file: "two.mp3", s: 1, part: true },
  "and the basil.": { file: "basil.mp3", s: 1, part: true },
};

test("a line plays its own take; an edited or unknown line has none", () => {
  assert.deepEqual(files("Hello there.", SAMPLE), ["hello.mp3"]);
  for (const t of ["Hello there", "Hello there!", "hello there.", "Hello there. Friend.", "", null, undefined]) assert.equal(files(t, SAMPLE), null, String(t));
});

test("the greeting matches any player's name, and the recorded words leave the name out", () => {
  for (const name of ["Ada", "friend", "Mr. O'Neil (x2)", "李雷", "$& .*", "a, b. c"]) {
    assert.deepEqual(files(`Welcome, ${name}. This is my garden.`, SAMPLE), ["welcome.mp3"], name);
  }
  assert.equal(files("Welcome, Ada. This is my yard.", SAMPLE), null, "edited words");
  assert.equal(files("Welcome. This is my garden!", SAMPLE), null);
  assert.equal(nameless("Welcome, {name}. This is my garden."), "Welcome. This is my garden.");
  assert.equal(nameless("Hello there."), "Hello there.");
});

test("a verdict is joined from its phrases, only when every word is recorded", () => {
  assert.deepEqual(files("A good pot. I missed the beans, and two more.", SAMPLE), ["good.mp3", "beans.mp3", "two.mp3"]);
  assert.deepEqual(files("A good pot. I missed the beans and the basil.", SAMPLE), ["good.mp3", "beans.mp3", "basil.mp3"]);
  assert.deepEqual(files("A good pot. I missed the beans.", SAMPLE), ["good.mp3", "beans-end.mp3"]);
  assert.equal(files("A good pot. I missed the beans, and three more.", SAMPLE), null);
  assert.equal(files("A great pot. I missed the beans, and two more.", SAMPLE), null);
  assert.equal(files("Hello there. I missed the beans.", SAMPLE), null, "whole lines are never glued to phrases");
});

test("every fixed Rowan line has a recording", () => {
  for (const b of BEATS) for (const name of ["Ada", "friend"]) assert.ok(recordingFor(lineFor(b, name)), `${b.id}: ${b.text}`);
  for (const id of ["level-1", "level-2", "level-3", "level-4"]) assert.ok(recordingFor(HANDOFFS[id].line), id);
});

// Every verdict stew.js can word: any set of missing dishes, with rosemary on the menu or not.
function everyVerdict() {
  const lines = new Set();
  for (const dishes of [DISHES, DISHES.filter((d) => !d.optional)]) {
    for (let mask = 0; mask < 2 ** dishes.length; mask++) {
      const missing = dishes.filter((_, i) => mask & (1 << i));
      const kinds = dishes.length - missing.length;
      for (const bowls of [1, 4, 5]) lines.add(verdict(bowls, kinds, missing));
      if (missing.some((d) => d.id === "blueberry")) lines.add(jamVerdict(missing));
    }
  }
  return lines;
}
test("every verdict Rowan can give at dinner has a recording", () => {
  const lines = everyVerdict();
  assert.ok(lines.size > 150, `${lines.size} verdicts`);
  assert.deepEqual([...lines].filter((l) => !recordingFor(l)), []);
});

test("the note in Level 5 is silent: never recorded", () => {
  assert.equal(HANDOFFS["level-5"].note, true);
  assert.equal(recordingFor(HANDOFFS["level-5"].line), null);
});

test("every manifest file exists, is a small mp3 with a real length, and none is left over", () => {
  const entries = Object.entries(TAKES);
  assert.ok(entries.length > 0);
  for (const [text, t] of entries) {
    assert.match(t.file, /^[a-z0-9-]+\.mp3$/, text);
    assert.ok(existsSync(DIR + t.file), t.file);
    const size = statSync(DIR + t.file).size;
    assert.ok(size > 1000 && size < 120000, `${t.file}: ${size} bytes`);
    assert.ok(t.s > 0.2 && t.s < 9, `${text}: ${t.s}s`);
  }
  const used = new Set(entries.map(([, t]) => t.file));
  assert.deepEqual(readdirSync(DIR).filter((f) => f.endsWith(".mp3") && !used.has(f)), []);
});

test("no key and no ElevenLabs call in anything the browser loads", () => {
  for (const f of ["../audio/index.js", "../audio/rowan.js", "../audio/rowan/manifest.js"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /api\.elevenlabs|xi-api-key|ELEVENLABS_API_KEY/, f);
  }
});

test("Rowan's voice is credited in the game", () => {
  assert.match(readFileSync(new URL("../ui/ending.js", import.meta.url), "utf8"), /Rowan's voice: elevenlabs\.io/);
});

// ---- playback, on a fake AudioContext ----
const LINE = HANDOFFS["level-1"].line;
const NEXT = HANDOFFS["level-2"].line;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let n = 0;
async function setup({ fetch, decode, silent = false, muted = false } = {}) {
  const data = new Map([["dw_audio_muted", muted ? "1" : "0"]]);
  const made = { contexts: 0, sources: [], blips: 0, fetches: [] };
  const param = () => new Proxy({ value: 1 }, { get: (t, k) => (k === "value" ? t.value : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const node = (extra = {}) => new Proxy({ ...extra }, { get: (t, k) => {
    if (k in t) return t[k];
    if (k === "connect") return (to) => to;
    if (k === "disconnect" || k === "setPeriodicWave" || k === "start" || k === "stop") return () => {};
    if (k === "onended" || k === "buffer" || k === "then") return undefined;
    return (t[k] = param());
  }, set: (t, k, v) => { t[k] = v; return true; } });
  class Ctx {
    constructor() { made.contexts += 1; this.state = "running"; this.currentTime = 1; this.sampleRate = 44100; this.destination = node(); }
    resume() { this.state = "running"; return Promise.resolve(); }
    suspend() { this.state = "suspended"; return Promise.resolve(); }
    createGain() { return node(); } createDynamicsCompressor() { return node(); } createBiquadFilter() { return node(); }
    createStereoPanner() { return node(); } createPeriodicWave() { return {}; }
    createBuffer(c, len, rate) { return { duration: len / rate, length: len, getChannelData: () => new Float32Array(len) }; }
    createOscillator() { return node({ start: () => { made.blips += 1; } }); }
    createBufferSource() {
      const s = node({ start: () => { if (s.buffer?.take) made.sources.push(s); }, stop: () => { s.stopped = true; } });
      s.stopped = false;
      return s;
    }
    decodeAudioData(buf) { return decode ? decode(buf) : Promise.resolve({ take: true, duration: 3 }); }
  }
  globalThis.window = {
    localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) },
    AudioContext: Ctx, __dwAudioSilent: silent,
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, ...rest) => { made.fetches.push(String(url)); return (fetch || (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })))(url, ...rest); };
  const audio = await import(`../audio/index.js?rowan-${++n}`);
  const done = () => { delete globalThis.window; globalThis.fetch = realFetch; };
  const open = () => { audio.setMuted(false); made.blips = 0; made.sources.length = 0; }; // the sound switch counts as the first gesture
  return { audio, made, open, done };
}
const live = (made) => made.sources.filter((s) => !s.stopped).length;

test("playback: a recorded line plays its take, and no blips", async () => {
  const { audio, made, open, done } = await setup();
  try {
    open();
    audio.voice("rowan", LINE);
    await tick(20);
    assert.equal(made.sources.length, 1);
    assert.equal(made.blips, 0);
    assert.equal(made.fetches.length, 1);
    assert.match(made.fetches[0], /audio\/rowan\/[a-z0-9-]+\.mp3$/);
  } finally { done(); }
});

test("playback: a pet, or a Rowan line without a take, still babbles and fetches nothing", async () => {
  const { audio, made, open, done } = await setup();
  try {
    open();
    audio.voice("mango", LINE);
    assert.ok(made.blips > 0);
    made.blips = 0;
    audio.voice("rowan", "A line nobody has recorded.");
    assert.ok(made.blips > 0);
    await tick(20);
    assert.deepEqual([made.fetches.length, made.sources.length], [0, 0]);
  } finally { done(); }
});

test("playback: muted, silent or before the first gesture makes no context, and muted or silent no fetch", async () => {
  for (const opts of [{ muted: true }, { silent: true }]) {
    const { audio, made, done } = await setup(opts);
    try {
      if (opts.silent) audio.setMuted(false);
      audio.preloadVoice("rowan", LINE);
      audio.voice("rowan", LINE).stop();
      await tick(10);
      assert.deepEqual([made.contexts, made.fetches.length], [0, 0], JSON.stringify(opts));
      assert.equal(audio.voiceLength("rowan", LINE), 0, "nothing will be heard");
    } finally { done(); }
  }
  const { audio, made, done } = await setup();
  try {
    audio.voice("rowan", LINE);
    await tick(10);
    assert.equal(made.contexts, 0, "no gesture yet");
  } finally { done(); }
});

test("playback: stopping while the take still loads means no sound at all, ever", async () => {
  let arrive;
  const { audio, made, open, done } = await setup({ fetch: () => new Promise((r) => { arrive = () => r({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }); }) });
  try {
    open();
    const h = audio.voice("rowan", LINE);
    await tick(5);
    h.stop();
    arrive();
    await tick(1000); // past the point where a late take gives way to blips
    assert.deepEqual([made.sources.length, made.blips], [0, 0]);
  } finally { done(); }
});

test("playback: a take that fails to load or decode falls back to blips", async () => {
  const bad = {
    offline: { fetch: () => Promise.reject(new TypeError("offline")) },
    missing: { fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(8) }) },
    broken: { decode: () => Promise.reject(new Error("bad mp3")) },
  };
  for (const [why, opts] of Object.entries(bad)) {
    const { audio, made, open, done } = await setup(opts);
    try {
      open();
      audio.voice("rowan", LINE);
      await tick(20);
      assert.ok(made.blips > 0, why);
      assert.equal(made.sources.length, 0, why);
    } finally { done(); }
  }
});

test("playback: a take that is too slow gives way to blips, and never joins in late", async () => {
  let arrive;
  const { audio, made, open, done } = await setup({ fetch: () => new Promise((r) => { arrive = () => r({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }); }) });
  try {
    open();
    audio.voice("rowan", LINE);
    await tick(1000);
    assert.ok(made.blips > 0, "blips within a second");
    arrive();
    await tick(20);
    assert.equal(made.sources.length, 0);
  } finally { done(); }
});

test("playback: the caption finishing leaves a recording talking; the next line cuts it", async () => {
  const { audio, made, open, done } = await setup();
  try {
    open();
    const first = audio.voice("rowan", LINE);
    first.typed();
    await tick(20);
    assert.equal(live(made), 1, "still talking after the typing, even if it was loading then");
    first.typed();
    assert.equal(live(made), 1);
    const second = audio.voice("rowan", NEXT);
    assert.equal(live(made), 0, "a new line stops the last one at once");
    await tick(20);
    assert.equal(live(made), 1);
    second.stop();
    assert.equal(live(made), 0);
  } finally { done(); }
});

test("playback: no blips start once the caption has finished, if the take then fails", async () => {
  let fail;
  const { audio, made, open, done } = await setup({ fetch: () => new Promise((_, r) => { fail = () => r(new Error("offline")); }) });
  try {
    open();
    audio.voice("rowan", LINE).typed();
    fail();
    await tick(20);
    assert.deepEqual([made.blips, made.sources.length], [0, 0]);
  } finally { done(); }
});

test("playback: muting stops a line for good, playing or still loading", async () => {
  const { audio, made, open, done } = await setup();
  try {
    open();
    audio.voice("rowan", LINE);
    await tick(20);
    audio.setMuted(true);
    assert.equal(live(made), 0);
    open();
    audio.voice("rowan", LINE);
    audio.setMuted(true);
    audio.setMuted(false);
    made.blips = 0;
    await tick(20);
    assert.equal(live(made), 0, "a line muted while loading never starts");
    assert.equal(made.blips, 0);
  } finally { done(); }
});

test("playback: a preloaded line is not fetched twice, and a failed one is tried again", async () => {
  const ok = await setup();
  try {
    ok.open();
    ok.audio.preloadVoice("rowan", LINE);
    ok.audio.preloadVoice("rowan", LINE);
    await tick(10);
    ok.audio.voice("rowan", LINE);
    await tick(10);
    assert.deepEqual([ok.made.fetches.length, ok.made.sources.length], [1, 1]);
  } finally { ok.done(); }
  let up = false;
  const flaky = await setup({ fetch: async () => { if (!up) throw new Error("offline"); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; } });
  try {
    flaky.open();
    flaky.audio.preloadVoice("rowan", LINE);
    await tick(10);
    up = true;
    flaky.audio.voice("rowan", LINE);
    await tick(10);
    assert.equal(flaky.made.sources.length, 1);
  } finally { flaky.done(); }
});

test("a joined verdict plays every part once, and its length counts them all", async () => {
  const line = verdict(4, 9, DISHES.slice(0, 3));
  const parts = recordingFor(line);
  assert.equal(parts.length, 3);
  assert.ok(recordedLength(line) >= parts.reduce((s, p) => s + p.s, 0));
  const { audio, made, open, done } = await setup();
  try {
    open();
    const h = audio.voice("rowan", line);
    await tick(20);
    assert.equal(made.sources.length, 3);
    assert.equal(audio.voiceLength("rowan", line), recordedLength(line));
    h.stop();
    assert.equal(live(made), 0);
  } finally { done(); }
});

// The rating bowls wait for the end of a recorded verdict (ui/ending.js).
test("the first rating bowl sounds after the verdict, never sooner than it used to", async () => {
  const { bowlsAt } = await import("../ui/ending.js");
  assert.equal(bowlsAt(0), 1.4);
  assert.equal(bowlsAt(0.8), 1.4);
  assert.ok(bowlsAt(3.5) >= 3.5 && bowlsAt(3.5) <= 4);
});
