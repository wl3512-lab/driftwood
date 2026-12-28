// Films the two controls, tap and drag, in the real level 1 and swaps the clip
// into both trailers (frames 1128 to 1427, the old hands-on part that still
// showed press and hold). Also exports the two small loops and the trailer for
// the case study. Check the result with scripts/test-controls-clip.cjs.
//
//   PLAYWRIGHT_MODULE=... CHROME_PATH=... BASE_URL=http://127.0.0.1:8766 \
//   OUT=<work folder> SITE=<case study's driftwood-v2 folder> \
//   node scripts/make-controls-clip.cjs [film|cut]     (no word: both)
//
// The old trailer is read from git (BASE), so running this twice is safe.
const { execFile, execFileSync } = require("child_process");
const fs = require("fs"), path = require("path");
const H = require("./v2-actions-helper.cjs");
const root = path.join(__dirname, "..");
const BASE = process.env.BASE || "4777ecd", URL_ = process.env.BASE_URL || "http://127.0.0.1:8766";
const OUT = process.env.OUT, SITE = process.env.SITE;
if (!OUT) throw new Error("set OUT to a work folder");
const FROM = 1128, SHOT = 75, FPS = 30;
const SIZES = { wide: { width: 1280, height: 720, dpr: 2 }, tall: { width: 390, height: 844, dpr: 2 } };
const CAPTIONS = ["Tap to dig.", "Drag to plant.", "Drag to hold them up.", "Trust, but check."];
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const ff = (...a) => new Promise((ok, no) => execFile("ffmpeg", ["-v", "error", "-y", ...a], (e, _, err) => (e ? no(new Error(err.slice(0, 600))) : ok())));

// A round pointer the viewer can follow: it shrinks and rings on a press, and
// leaves a short trail while it carries something.
function pointer() {
  window.__dwAutoAct = false;
  try { localStorage.setItem("dw2_extra_chores", "0"); } catch { /* session only */ }
  addEventListener("DOMContentLoaded", () => {
    const css = document.createElement("style");
    css.textContent = `.demo-p,.demo-r,.demo-t{position:fixed;left:0;top:0;pointer-events:none;border-radius:50%;z-index:2147483647;margin:-20px 0 0 -20px;width:40px;height:40px;box-sizing:border-box}
      .demo-p i{display:block;width:100%;height:100%;box-sizing:border-box;border-radius:50%;background:rgba(255,255,255,.72);border:3px solid #2b1d14;transition:transform .12s,background .12s}
      .demo-p.is-down i{transform:scale(.68);background:#f6c445}
      .demo-r{border:4px solid #f6c445;animation:demo-r .5s ease-out forwards}.demo-t{background:rgba(246,196,69,.55);animation:demo-t .4s linear forwards}
      @keyframes demo-r{from{scale:.6;opacity:1}to{scale:2.1;opacity:0}}@keyframes demo-t{from{scale:.45;opacity:.8}to{scale:.1;opacity:0}}`;
    const p = document.createElement("div"); p.className = "demo-p"; p.append(document.createElement("i"));
    document.head.append(css); document.body.append(p);
    let down = false, last = [0, 0];
    const put = (el, x, y) => { el.style.translate = `${x}px ${y}px`; };
    const drop = (cls, x, y) => { const e = document.createElement("div"); e.className = cls; put(e, x, y); document.body.insertBefore(e, p); setTimeout(() => e.remove(), 520); };
    addEventListener("pointermove", (e) => { put(p, e.clientX, e.clientY); if (down && Math.hypot(e.clientX - last[0], e.clientY - last[1]) > 14) { last = [e.clientX, e.clientY]; drop("demo-t", ...last); } }, true);
    addEventListener("pointerdown", (e) => { down = true; last = [e.clientX, e.clientY]; p.classList.add("is-down"); drop("demo-r", ...last); }, true);
    addEventListener("pointerup", () => { down = false; p.classList.remove("is-down"); }, true);
  });
}

async function film(chromium, name) {
  // The screencast ignores an emulated pixel ratio, so the browser itself runs at that ratio.
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--use-angle=metal", `--force-device-scale-factor=${SIZES[name].dpr}`] });
  try { await play(browser, name); } finally { await browser.close(); }
}
async function play(browser, name) {
  const { width, height, dpr } = SIZES[name], dir = path.join(OUT, name);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: null });
  await ctx.addInitScript({ path: path.join(__dirname, "test-mute.js") });
  await ctx.addInitScript(pointer);
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), frames = [];
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 0, mobile: false }); // 0: keep the browser's own ratio
  const inner = () => page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
  const got = await inner(); if (got.join() !== [width, height, dpr].join()) throw new Error(`${name}: the window is ${got}`);
  cdp.on("Page.screencastFrame", (f) => { frames.push([f.metadata.timestamp * 1000, f.data]); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
  const box = async (sel) => { const b = await page.locator(sel).first().boundingBox(); if (!b) throw new Error("missing " + sel); return b; };
  const mid = (b, fx = .5, fy = .5) => [b.x + b.width * fx, b.y + b.height * fy];
  let at = [width * .6, height * .6];
  const glide = async (to, ms) => { // eased, on the clock, so a slow machine never changes the length
    const a = at, t0 = Date.now(); let k = 0;
    while (k < 1) { k = Math.min(1, (Date.now() - t0) / ms); const e = k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2; await page.mouse.move(a[0] + (to[0] - a[0]) * e, a[1] + (to[1] - a[1]) * e); await sleep(8); }
    at = to;
  };
  const tap = async () => { await page.mouse.down(); await sleep(130); await page.mouse.up(); };
  const card = async (mode) => { await page.waitForSelector(`main.level .act[data-mode="${mode}"]`, { timeout: 15000 }); await H.actionIdle(page); };
  const marks = [];
  const shot = async (rest, moves) => { // rest: where the pointer waits; moves: [ms into the shot, what to do]
    await glide(rest, 200); await sleep(700);
    const t0 = Date.now(); marks.push(t0);
    for (const [ms, go] of moves) { await sleep(t0 + ms - Date.now()); await go(); }
    await sleep(t0 + SHOT / FPS * 1000 + 250 - Date.now());
  };
  await page.goto(`${URL_}/v2/?screen=level&level=level-1`); await page.evaluate(() => document.fonts.ready);
  await page.locator("[data-act-skip]").waitFor({ timeout: 10000 }); await H.skipChore(page);
  await page.getByText("Where should the sunflowers go?").first().click();
  await page.getByRole("button", { name: /do it/i }).first().click({ timeout: 15000 });
  await card("tap-target");
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: width * dpr, maxHeight: height * dpr });

  const south = await box(".act__zone");
  await shot(mid(south, .85, .8), [[250, () => glide(mid(south, .34, .45), 480)], [800, tap], [1020, () => glide(mid(south, .66, .62), 480)], [1600, tap]]);
  const carry = async (item, to) => [[100, () => glide(item, 330)], [500, () => page.mouse.down()], [560, () => glide(to, 1000)], [1600, () => page.mouse.up()]];
  await card("drag"); let item = mid(await box("main.level .act__item"));
  await shot(mid(south, .85, .85), await carry(item, mid(south, .5, .5)));
  await card("tap-target"); await glide(mid(south), 150); await tap();
  await card("drag"); item = mid(await box("main.level .act__item"));
  await shot(mid(south, .85, .85), await carry(item, mid(south, .5, .5)));
  await page.getByText("How often do I water?").first().click({ timeout: 15000 });
  await page.getByRole("button", { name: /do it/i }).first().click({ timeout: 15000 });
  await card("tap-target"); const east = await box(".act__zone");
  await shot(mid(east, .85, .85), [[250, () => glide(mid(east, .4, .5), 480)], [800, tap]]);
  await cdp.send("Page.stopScreencast"); await ctx.close();

  marks.forEach((t0, s) => { // the newest frame at each thirtieth of a second
    const d = path.join(dir, "s" + s); fs.mkdirSync(d); let used = new Set();
    for (let k = 0; k < SHOT; k++) { let j = -1; while (j + 1 < frames.length && frames[j + 1][0] <= t0 + k * 1000 / FPS) j++; if (j < 0) throw new Error("no frame yet"); used.add(j); fs.writeFileSync(path.join(d, String(k).padStart(3, "0") + ".jpg"), Buffer.from(frames[j][1], "base64")); }
    console.log(name, "shot", s, used.size, "different frames of", SHOT);
  });
}

async function captions(browser) {
  const font = fs.readFileSync(path.join(root, "v2/fonts/PixelifySans.woff2")).toString("base64");
  const page = await browser.newPage({ viewport: { width: 1080, height: 400 } });
  for (const [name, px, max] of [["wide", 62, 520], ["tall", 74, 1000]]) for (const [i, text] of CAPTIONS.entries()) {
    await page.setContent(`<style>@font-face{font-family:P;src:url(data:font/woff2;base64,${font})}body{margin:0;background:none}
      p{margin:0;display:inline-block;max-width:${max}px;padding:22px 34px 26px;font:500 ${px}px/1.15 P;color:${i === 3 ? "#c62828" : "#2b1d14"};background:#fff5dc;border:5px solid #2b1d14;box-shadow:12px 12px 0 #2b1d14;text-wrap:balance}div{display:inline-block;padding:0 14px 14px 0}</style><div><p>${text}</p></div>`);
    await page.evaluate(() => document.fonts.ready); await sleep(60);
    await page.locator("div").screenshot({ path: path.join(OUT, `cap-${name}-${i}.png`), omitBackground: true });
  }
  await page.close();
}

const X264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart"];
const TV = "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p";
// Wide: the garden and the card, 1067 by 600 of the 1280 by 720 screen. The caption
// sits on the bed the player is not using.
const WIDE_AT = ["940:170", "940:170", "940:170", "96:300"];
async function cut(name, file) {
  const old = path.join(OUT, `old-${file}.mp4`), dest = path.join(root, `docs/trailer/driftwood-trailer-${file}.mp4`);
  fs.writeFileSync(old, execFileSync("git", ["-C", root, "show", `${BASE}:docs/trailer/driftwood-trailer-${file}.mp4`], { maxBuffer: 1 << 28 }));
  const args = ["-i", old], f = [], wide = name === "wide";
  for (let s = 0; s < 4; s++) {
    args.push("-framerate", FPS, "-i", path.join(OUT, name, "s" + s, "%03d.jpg"), "-loop", 1, "-framerate", FPS, "-t", SHOT / FPS, "-i", path.join(OUT, `cap-${name}-${s}.png`));
    const v = 1 + s * 2;
    if (wide) f.push(`[${v}:v]crop=2134:1200:0:240,scale=1920:1080:flags=lanczos,${TV}[g${s}]`);
    // Upright: the phone at the old trailer's place, over a dark, blocky copy of itself.
    else f.push(`[${v}:v]split[a${s}][b${s}];[a${s}]scale=12:22:flags=area,scale=1080:1920:flags=neighbor,lutrgb=r=val*.45:g=val*.45:b=val*.45[bg${s}];[b${s}]scale=740:-2:flags=lanczos,crop=740:1600:0:0[ph${s}];[bg${s}][ph${s}]overlay=170:300,${TV}[g${s}]`);
    f.push(`[${v + 1}:v]format=rgba,fade=in:st=0:d=0.3:alpha=1[c${s}];[g${s}][c${s}]overlay=${wide ? WIDE_AT[s] : "40:110"}:format=yuv420,setsar=1,fps=${FPS},trim=end_frame=${SHOT},setpts=N/${FPS}/TB[s${s}]`);
  }
  const old420 = "format=yuv420p,setsar=1,setpts=PTS-STARTPTS";
  f.push(`[0:v]split[x][y];[x]trim=end_frame=${FROM},${old420}[head];[y]trim=start_frame=${FROM + SHOT * 4},${old420}[tail];[head][s0][s1][s2][s3][tail]concat=n=6:v=1[v]`);
  await ff(...args.map(String), "-filter_complex", f.join(";"), "-map", "[v]", "-map", "0:a", "-c:a", "copy", ...X264, "-r", "30", "-crf", "17", "-preset", "medium", dest);
}
const LOOPS = [[0, "tap", 54, 0.6], [1, "drag", 64, 0]];
async function site() {
  fs.mkdirSync(SITE, { recursive: true });
  const trailer = ff("-i", path.join(root, "docs/trailer/driftwood-trailer-16x9.mp4"), "-an", "-vf", "scale=1280:720:flags=lanczos", ...X264, "-crf", "23", "-preset", "medium", path.join(SITE, "trailer.mp4"));
  // The loops are the phone's garden and its card, 390 by 550 of the screen.
  // Each ends before the next step's card can say the other control for long.
  for (const [s, id, end, hold] of LOOPS)
    await ff("-framerate", "30", "-i", path.join(OUT, "tall", "s" + s, "%03d.jpg"), "-vf", `crop=780:1100:0:532,trim=end_frame=${end},tpad=stop_mode=clone:stop_duration=${hold},${TV}`, ...X264, "-crf", "20", "-preset", "slow", path.join(SITE, `controls-${id}.mp4`));
  await trailer;
}

(async () => {
  const what = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
  if (what !== "cut") {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--use-angle=metal"] });
    try { await captions(browser); } finally { await browser.close(); }
    for (const n of Object.keys(SIZES)) await film(chromium, n); // one at a time: two at once drops frames
  }
  if (what !== "film") { await Promise.all([cut("wide", "16x9").then(() => SITE && site()), cut("tall", "9x16")]); }
})().catch((e) => { console.error(e); process.exit(1); });
