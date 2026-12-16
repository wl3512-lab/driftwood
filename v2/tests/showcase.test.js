// The item a question is about pops up in the scene (step.show), with fine
// print on its label the player can read by hovering it (Level 3's leaking
// spray bottle: "keep it in its own bottle").
import { test } from "node:test";
import assert from "node:assert/strict";
import L3 from "../levels/level-3.js";
import { resolveLevel } from "../engine/variants.js";
import { createRun, reduce } from "../engine/level-runner.js";
import { showcaseFor } from "../mechanics/showcase.js";

const LEAK = resolveLevel(L3, { "bug-spray": 1 });
const BASE = resolveLevel(L3);

// Through the aphids question (followed), skipping its chores, to the bug-spray ask.
function toBugSpray(level) {
  let state = createRun(level);
  for (let i = 0; i < 40 && level.steps[state.stepIndex]?.id !== "bug-spray"; i++) {
    const a = state.phase === "ask" ? { type: "ask" } : { type: "doIt" };
    const out = reduce(level, state, a);
    if (out.state === state) {
      // A chore is in the way: skip it.
      const s2 = reduce(level, state, { type: "chore", id: level.chores?.find(() => true)?.id, skip: true });
      state = s2.state;
    } else state = out.state;
  }
  return state;
}

test("the leaking-bottle question carries the spray bottle, its label and fine print", () => {
  const step = LEAK.steps.find((s) => s.id === "bug-spray");
  assert.match(step.chip, /leaking/);
  assert.ok(step.show, "the variant shows an item");
  assert.equal(step.show.item, "l3-spray-bottle");
  assert.ok(step.show.label, "the bottle has a label");
  assert.match(step.show.fine, /own (bottle|container)/i);
  assert.match(step.show.fine, /(different|another|other) (bottle|container)/i);
  assert.equal(step.show.evidence, "bean", "reading it counts as checking the label card");
});

test("the almanac's bug spray card says it too", () => {
  const card = LEAK.evidence.find((e) => e.id === "bean");
  assert.ok(card.lines.some((l) => /(different|another|other) (bottle|container)/i.test(l)), card.lines.join(" | "));
});

test("the bottle only pops up once the question is asked, until the step is done", () => {
  let state = toBugSpray(LEAK);
  assert.equal(LEAK.steps[state.stepIndex].id, "bug-spray");
  assert.equal(state.phase, "ask");
  assert.equal(showcaseFor(LEAK, state), null, "not before asking");
  state = reduce(LEAK, state, { type: "ask" }).state;
  assert.equal(state.phase, "advice");
  assert.equal(showcaseFor(LEAK, state)?.item, "l3-spray-bottle");
  state = reduce(LEAK, state, { type: "flag" }).state;
  assert.equal(showcaseFor(LEAK, state)?.item, "l3-spray-bottle", "still there while naming the slip");
  state = reduce(LEAK, state, { type: "name", id: "reckless" }).state;
  state = reduce(LEAK, state, { type: "fix", id: "label" }).state;
  assert.equal(state.phase, "reanswer");
  assert.equal(showcaseFor(LEAK, state)?.item, "l3-spray-bottle", "still there while finding the source");
  state = reduce(LEAK, state, { type: "doIt" }).state;
  assert.notEqual(LEAK.steps[state.stepIndex]?.id, "bug-spray");
  assert.equal(showcaseFor(LEAK, state), null, "gone once the step is done");
});

test("questions without show (the base gloves question) pop nothing up", () => {
  let state = toBugSpray(BASE);
  state = reduce(BASE, state, { type: "ask" }).state;
  assert.equal(showcaseFor(BASE, state), null);
});
