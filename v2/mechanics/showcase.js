// The item a question is about, popped up in the scene (step.show):
//   show: { item, name, label, fine, evidence }
// item: sprite id (v2/art/<item>.svg); label: the big print on it; fine: the
// fine print you read by hovering (or tapping) the label; evidence: the card id
// that reading it counts as checking. It shows from the moment the question is
// asked until the step is done (never while choosing what to ask, or after).
import { currentStep } from "../engine/level-runner.js";

const ASKED = new Set(["advice", "pushback", "disagree", "name", "fix", "reanswer"]);

export function showcaseFor(level, state) {
  if (!ASKED.has(state?.phase)) return null;
  return currentStep(level, state)?.show || null;
}
