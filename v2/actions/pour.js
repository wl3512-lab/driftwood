// Pour: like water, with any liquid item.
//   { kind: "pour", item?: "can" | "<art>", target }
import water from "./water.js";

export default {
  kind: "pour",
  mode: "tap",
  tapTarget: true, // tap the target itself (runner.js): no dragging
  noun: (a, n) => n.item(a.item),
  say: (a, n) => `Tap the ${n.list(a.targets)} and the ${n.item(a.item)} pours`,
  done: (a, n, tg) => `Soaked the ${n.target(tg)}.`,
  animate: (layer, at, ctx) => water.animate(layer, at, ctx),
};
