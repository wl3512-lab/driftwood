// Rowan's stew dinner rating (engine/stew.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rateStew, verdict, DISHES, LOST, caughtOn } from "../engine/stew.js";
import * as STEW from "../engine/stew.js";
import { MAP, LEVELS } from "../levels/index.js";
import { PLANTS } from "../levels/plants.js";
import { POT_SLOTS, potMap } from "../ui/story-art.js";

const IDS = MAP.map((m) => m.id);
const all = (stars, fooled) => ({ levels: Object.fromEntries(IDS.map((id) => [id, { stars, fooled }])) });

test("the final corrected crop in each level reaches Rowan's dinner", () => {
  const dinner = rateStew(all(3, false), IDS);
  for (const level of Object.values(LEVELS)) {
    const final = level.steps.findLast((s) => s.kind === "drift").goodEffect;
    // Unidentified wild berries are tagged and left alone, never served.
    for (const crop of [final, ...(final.extra || [])].filter((c) => c.plant !== "wildberry")) {
      assert.equal(dinner.dishes.find((d) => d.id === crop.plant)?.present, true, `${crop.plant} reaches dinner`);
    }
  }
});

test("a crop planted only after correcting Biscuit is absent if his advice was followed", () => {
  const dinner = rateStew(all(1, true), IDS);
  const spinach = dinner.dishes.find((d) => d.id === "spinach");
  assert.ok(spinach, "spinach is on the menu");
  assert.equal(spinach.present, false);
  assert.match(spinach.why, /never planted/i);
});

test("spinach has a visible chunk in the stew pot", () => {
  assert.ok(POT_SLOTS.includes("spinach"));
  assert.notDeepEqual(potMap(POT_SLOTS), potMap(POT_SLOTS.filter((id) => id !== "spinach")));
});

test("every dish is a plant the levels grow, and every level can lose one", () => {
  for (const d of DISHES) assert.ok(PLANTS.some((p) => p.id === d.id), d.id);
  for (const id of IDS) assert.ok(DISHES.some((d) => d.id === LOST[id].dish && d.level === id), id);
});

test("caught all five, three stars each: five bowls, every kind, and he says so", () => {
  const r = rateStew(all(3, false), IDS);
  assert.equal(r.bowls, 5);
  // An old save (no crops): rosemary, grown on one version only, isn't on the menu.
  assert.equal(r.kinds, DISHES.filter((d) => !d.optional).length);
  assert.equal(r.missing.length, 0);
  assert.equal(r.line, "Eleven kinds, all thriving. Splendid.");
});

test("fooled in Levels 4 and 5: carrots, unplanted spinach and meadow flowers are missing", () => {
  const p = all(3, false);
  p.levels["level-4"] = { stars: 1, fooled: true };
  p.levels["level-5"] = { stars: 1, fooled: true };
  const r = rateStew(p, IDS);
  assert.deepEqual(r.missing.map((d) => d.id), ["carrot", "spinach", "flower"]);
  assert.equal(r.missing[0].why, LOST["level-4"].why);
  assert.equal(r.bowls, 4);
  assert.equal(r.line, "A good pot. I missed the carrots, and two more.");
});

test("one gap: a fine pot, and he says what he missed", () => {
  const p = all(3, false);
  p.levels["level-1"] = { stars: 1, fooled: true };
  assert.equal(rateStew(p, IDS).line, "A fine pot. I missed the tomatoes.");
});

test("fooled everywhere: a thin pot, fewest bowls", () => {
  const r = rateStew(all(1, true), IDS);
  assert.equal(r.missing.length, 6);
  assert.ok(r.bowls <= 2, `${r.bowls}`);
  assert.equal(r.line, "Thin, but honest. I missed the tomatoes, and five more.");
});

test("a replay that catches the drift fills the gap again", () => {
  assert.equal(caughtOn({ stars: 3, fooled: true }), true);
  assert.equal(caughtOn({ stars: 1, fooled: true }), false);
  assert.equal(caughtOn(undefined), false);
});

test("every kind there but weak plants: no gap, but fewer bowls and a different line", () => {
  const r = rateStew(all(1, false), IDS);
  assert.equal(r.missing.length, 0);
  assert.ok(r.bowls < 5);
  assert.equal(r.line, "Eleven kinds. Some had a hard season.");
});

test("unplayed levels are missing, never crash, and the bowls stay 1..5", () => {
  const r = rateStew({}, IDS);
  assert.equal(r.kinds, 0);
  assert.equal(r.bowls, 1);
  assert.equal(rateStew(null, IDS).bowls, 1);
  assert.ok(verdict(1, 0, []).length > 0);
});

test("at dinner, a helper under 75% trained glitches; 75% and up sits still", async () => {
  const { trainedFor } = await import("../progress.js");
  const { DINNER_GLITCH_BELOW } = await import("../ui/stew-dinner.js");
  assert.equal(DINNER_GLITCH_BELOW, 0.75);
  const progress = { levels: { "level-1": { trained: 0.5 }, "level-2": { trained: 5 / 6 }, "level-3": { stars: 2 } } };
  assert.ok(trainedFor(progress, "level-1") < DINNER_GLITCH_BELOW, "half trained glitches");
  assert.ok(trainedFor(progress, "level-2") >= DINNER_GLITCH_BELOW, "five sixths sits still");
  assert.ok(trainedFor(progress, "level-3") < DINNER_GLITCH_BELOW, "2 stars (old save) = 2/3 glitches");
});

// Fooled into the hedge-berry jam (Level 3's replay), Rowan says the jam was
// poisonous and he's sad, not just "I missed the blueberries". The variant
// tags its slip ("jam"); the save keeps the tags of slips that fooled you.
import { resolveLevel } from "../engine/variants.js";
import { createRun, reduce } from "../engine/level-runner.js";
import { recordLevel } from "../progress.js";

test("the jam replay tags its slip; the eat-them version doesn't", () => {
  const jam = resolveLevel(LEVELS["level-3"], { wildberries: 1 }).steps.find((s) => s.id === "wildberries");
  assert.match(jam.chip, /jam/);
  assert.equal(jam.slip, "jam");
  const eat = resolveLevel(LEVELS["level-3"]).steps.find((s) => s.id === "wildberries");
  assert.equal(eat.slip, undefined);
});

test("a fooled slip's tag is saved with the level; a caught one isn't", () => {
  const run = (lv, flag) => {
    let st = createRun(lv);
    for (let i = 0; i < 200 && st.phase !== "reveal"; i++) {
      const step = lv.steps[st.stepIndex];
      let a;
      if (st.phase === "ask") a = { type: "ask" };
      else if (st.phase === "advice" && flag && step.id === "wildberries") a = { type: "flag" };
      else if (st.phase === "name") a = { type: "name", id: step.correctFlaw };
      else if (st.phase === "fix") a = { type: "fix", id: step.correctFix };
      else a = { type: "doIt" };
      const out = reduce(lv, st, a);
      if (out.state === st) { const c = reduce(lv, st, { type: "chore", id: (lv.chores || []).map((x) => x.id).find((id) => reduce(lv, st, { type: "chore", id, skip: true }).state !== st), skip: true }); st = c.state; }
      else st = out.state;
    }
    return st;
  };
  const lv = resolveLevel(LEVELS["level-3"], { wildberries: 1 });
  const fooled = run(lv, false);
  assert.equal(fooled.phase, "reveal");
  const p0 = { levels: {}, guide: [] };
  assert.deepEqual(recordLevel(p0, lv, fooled).levels["level-3"].slips, ["jam"]);
  const caught = run(lv, true);
  assert.equal(recordLevel(p0, lv, caught).levels["level-3"].slips, undefined);
});

test("Rowan is sad about the poisonous jam instead of missing the blueberries", () => {
  const base = all(3, false);
  const jammed = { levels: { ...base.levels, "level-3": { stars: 1, fooled: true, slips: ["jam"], crops: { row: { bean: "thriving" }, tub: { blueberry: "pecked" }, hedge: { wildberry: "picked" } } } } };
  const r = rateStew(jammed, IDS);
  assert.match(r.line, /jam/i);
  assert.match(r.line, /poison/i);
  assert.match(r.line, /sad/i);
  assert.doesNotMatch(r.line, /missed the blueberries/);
  const eaten = { levels: { ...base.levels, "level-3": { stars: 1, fooled: true, crops: { row: { bean: "thriving" }, tub: { blueberry: "pecked" }, hedge: { wildberry: "picked" } } } } };
  assert.doesNotMatch(rateStew(eaten, IDS).line, /jam/i, "raw berries: no jam line");
  const later = { levels: { ...base.levels, "level-3": { stars: 3, fooled: true, slips: ["jam"], crops: { row: { bean: "thriving" }, tub: { blueberry: "thriving" }, hedge: { wildberry: "tagged" } } } } };
  assert.doesNotMatch(rateStew(later, IDS).line, /jam/i, "blueberries back on the table: no jam line");
});

test("the jam line still names any other missing dish", () => {
  const base = all(3, false);
  const p = { levels: { ...base.levels,
    "level-1": { stars: 1, fooled: true, crops: { sunny: { tomato: "damaged", sunflower: "thriving" }, east: { lettuce: "thriving" } } },
    "level-3": { stars: 1, fooled: true, slips: ["jam"], crops: { tub: { blueberry: "pecked" }, hedge: { wildberry: "picked" }, row: { bean: "thriving" } } } } };
  const r = rateStew(p, IDS);
  assert.match(r.line, /poison/i);
  assert.match(r.line, /tomatoes/);
});

// The dinner opens with a pixel transition (blocks clear in a random order),
// then the meal is served: the pot first, then dish by dish outward, and only
// then does Rowan speak. About 3 s in all.
test("the dinner reveal: pixels clear, the pot is served first, Rowan speaks last", async () => {
  const { SERVE, serveDelays, pixelOrder } = await import("../ui/stew-dinner.js");
  const d = serveDelays([27, 37, 50, 61, 76, 88]);
  assert.equal(Math.min(...d), d[2], "the pot (centre) comes out first");
  assert.ok(d[2] >= SERVE.pixels, "nothing is served before the pixels have cleared");
  assert.ok(d[1] < d[0] && d[3] < d[4] && d[4] < d[5], "then outward from the pot");
  assert.ok(SERVE.line > Math.max(...d), "Rowan speaks after the last dish");
  assert.ok(SERVE.line <= 3.2, "the whole reveal stays short");
  const order = pixelOrder(96, () => 0.5);
  assert.equal(order.length, 96);
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 96 }, (_, i) => i), "every block clears once");
});

test("every jam line stays one short line (14 words at most)", () => {
  const many = [{ id: "blueberry", name: "blueberries" }, { id: "tomato", name: "tomatoes" }, { id: "basil", name: "basil" }, { id: "carrot", name: "carrots" }];
  const { jamVerdict } = STEW;
  for (let n = 1; n <= many.length; n++) assert.ok(jamVerdict(many.slice(0, n)).split(/\s+/).length <= 14, jamVerdict(many.slice(0, n)));
});
