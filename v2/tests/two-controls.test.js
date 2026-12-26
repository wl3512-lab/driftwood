// Two controls only (Lucy, 2026-12-25, after user testing: "too many different
// controls like drag/tap/hold"): tap = do something here, drag = carry this there.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { kinds, kindOf, register } from "../actions/registry.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const levels = readdirSync(new URL("../levels/", import.meta.url)).filter((f) => /^level-\d\.js$/.test(f));

test("every action kind is a tap or a drag, and nothing else can register", () => {
  for (const k of kinds()) assert.ok(["tap", "drag"].includes(kindOf(k).mode), k);
  assert.equal(kindOf("hold"), null);
  assert.throws(() => register({ kind: "x", mode: "hold", animate() {} }), /bad action kind/);
});

test("no level asks for a hold, or for a second gesture after a tap", () => {
  assert.equal(levels.length, 5);
  for (const f of levels) {
    const src = read(`../levels/${f}`);
    assert.doesNotMatch(src, /kind: "hold"|\bsoak: ?\d/, f);
    assert.doesNotMatch(src, /press and hold|and hold\b|then hold/i, f);
  }
});

test("a drag instruction always says Drag, and a tap one never does", async () => {
  const seen = new Set();
  let drags = 0;
  const walk = (o, f) => {
    if (!o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (o.target && typeof o.say === "string" && kindOf(o.kind)) {
      const mode = o.tap ? "tap" : kindOf(o.kind).mode;
      if (mode === "drag") { drags += 1; assert.match(o.say, /\bdrag\b/i, `${f}: ${o.say}`); } else assert.doesNotMatch(o.say, /\bdrag\b/i, `${f}: ${o.say}`);
    }
    Object.values(o).forEach((x) => walk(x, f));
  };
  for (const f of levels) walk({ ...(await import(`../levels/${f}`)) }, f);
  assert.ok(drags > 10, `${drags} drag lines checked`);
});

test("the card shows one gesture hint, not a list of alternatives", () => {
  const src = read("../actions/runner.js");
  assert.doesNotMatch(src, /or tap tool|or tap it, then|Press and hold|Keep holding/);
});
