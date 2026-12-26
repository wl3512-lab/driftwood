// Tap targets must end up on their beds even when a stylesheet arrives late
// (slow wifi): they used to stay off the top of the garden, untappable.
// Serve the repo (or _site) first; BASE_URL, PLAYWRIGHT_MODULE, CHROME_PATH as in test-v2-actions.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE = process.env.BASE_URL || "http://127.0.0.1:8766/v2/";
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  let failed = 0;
  const cases = [];
  for (const level of [1, 4]) for (const css of ["actions.css", "level.css", "scenes.css"]) for (const [w, h] of [[1512, 830], [844, 390]]) cases.push([level, css, w, h]);
  const one = async ([level, css, width, height]) => {
    const name = `level-${level} late ${css} ${width}x${height}`;
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 900, serviceWorkers: "block" });
    try {
      await ctx.addInitScript(fs.readFileSync(path.join(__dirname, "test-mute.js"), "utf8"));
      await ctx.addInitScript(() => { window.__dwAutoAct = false; });
      const page = await ctx.newPage();
      await page.route(`**/${css}`, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
      await page.goto(`${BASE}?screen=level&level=level-${level}`);
      await page.waitForSelector(".act__spot", { state: "attached" });
      await page.waitForTimeout(2500);
      const bad = await page.evaluate(() => [...document.querySelectorAll(".act__spot")].filter((s) => {
        const r = s.getBoundingClientRect();
        return !s.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) || ![...document.querySelectorAll("[data-bed]")].some((b) => { const q = b.getBoundingClientRect(); return r.top >= q.top - 4 && r.bottom <= q.bottom + 4 && r.left >= q.left - 4 && r.right <= q.right + 4; });
      }).map((s) => { const r = s.getBoundingClientRect(); return `${s.dataset.spot}@${Math.round(r.x)},${Math.round(r.y)}`; }));
      assert.deepEqual(bad, []);
      console.log(`pass  ${name}`);
    } catch (e) { failed += 1; console.log(`FAIL  ${name}: ${e.message.replace(/\s+/g, " ").slice(0, 200)}`); }
    await ctx.close();
  };
  for (let i = 0; i < cases.length; i += 4) await Promise.all(cases.slice(i, i + 4).map(one));
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
