// Press: tap the target and the hand (or tool) pushes down on it once, then a
// result line appears beside it ("Damp: leave it"): the finger test, filling
// the can at the barrel, tipping a pot.
//   { kind: "press", item?, target, result?: "text" }
import { play, spawn, burst } from "./fx.js";

export default {
  kind: "press",
  mode: "tap",
  tapTarget: true, // tap the target itself (runner.js)
  noun: (a, n) => n.item(a.item),
  say: (a, n) => `Tap the ${n.list(a.targets)}`,
  done: (a, n, tg) => (a.result ? `${a.result}.` : `Done with the ${n.target(tg)}.`),
  async animate(layer, at, { reduced, face }) {
    const tool = spawn(layer, face(), at.x, at.y, "act__fx--tool");
    await burst([tool], () => play(tool, [
      { transform: "translate(-50%, -50%) translateY(-30px)", opacity: 0.6 },
      { transform: "translate(-50%, -50%) translateY(8px)", opacity: 1, offset: 0.45 },
      { transform: "translate(-50%, -50%) translateY(8px)", opacity: 1, offset: 0.8 },
      { transform: "translate(-50%, -50%) translateY(0)", opacity: 0 },
    ], { duration: reduced ? 120 : 800, easing: "ease-out" }));
  },
  land({ a, tg, last, stamp, textNode }) {
    if (last && a.result) stamp(tg, textNode(a.result), { cls: "act-mark--text" });
  },
};
