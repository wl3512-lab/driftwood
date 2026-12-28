// Checks the trailers after scripts/make-controls-clip.cjs swapped in the tap and
// drag demo (frames 1128 to 1427, 37.6 s to 47.6 s). Everything else must be the
// trailer as it was, and the sound must be untouched.
//   BASE=<git rev with the trailer before the swap> node scripts/test-controls-clip.cjs
const { execFileSync, spawnSync } = require("child_process");
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const root = path.join(__dirname, ".."), BASE = process.env.BASE || "4777ecd";
const FROM = 1128, TO = 1427, FRAMES = 2028;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dw-clip-"));
let failed = 0;
const check = (d, fn) => { try { fn(); console.log("PASS:", d); } catch (e) { failed++; console.log("FAIL:", d, "-", e.message.split("\n")[0]); } };
const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", f])).streams;
const audio = (f) => execFileSync("ffmpeg", ["-v", "error", "-i", f, "-map", "0:a", "-c", "copy", "-f", "md5", "-"]).toString().trim();
// SSIM of every frame against the old trailer, at a third of the size.
const ssim = (a, b) => {
  const log = path.join(tmp, path.basename(b) + ".log");
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", a, "-i", b, "-filter_complex", `[0:v]scale=iw/3:-2,format=yuv420p[x];[1:v]scale=iw/3:-2,format=yuv420p[y];[x][y]ssim=stats_file=${log}`, "-an", "-f", "null", "-"]);
  if (r.status) throw new Error(String(r.stderr).slice(0, 200));
  return fs.readFileSync(log, "utf8").trim().split("\n").map((l) => +l.match(/All:([\d.]+)/)[1]);
};
for (const [name, w, h] of [["16x9", 1920, 1080], ["9x16", 1080, 1920]]) {
  const now = path.join(root, `docs/trailer/driftwood-trailer-${name}.mp4`), was = path.join(tmp, name + ".mp4");
  fs.writeFileSync(was, execFileSync("git", ["-C", root, "show", `${BASE}:docs/trailer/driftwood-trailer-${name}.mp4`], { maxBuffer: 1 << 28 }));
  const v = probe(now).find((s) => s.codec_type === "video");
  check(`${name}: same size, length and speed`, () => assert.deepStrictEqual([v.width, v.height, +v.nb_frames, v.r_frame_rate], [w, h, FRAMES, "30/1"]));
  check(`${name}: plays on phones (H.264, 4:2:0)`, () => assert.deepStrictEqual([v.codec_name, v.pix_fmt], ["h264", "yuv420p"]));
  check(`${name}: the sound is the same, bit for bit`, () => assert.strictEqual(audio(now), audio(was)));
  const s = ssim(now, was);
  check(`${name}: every frame outside the demo is the old trailer`, () => { const bad = s.map((x, i) => [i, x]).filter(([i, x]) => (i < FROM || i > TO) && x < 0.95); assert(!bad.length, `${bad.length} frames differ, first ${bad[0]}`); });
  check(`${name}: the demo frames are new`, () => { const same = s.slice(FROM, TO + 1).filter((x) => x > 0.97).length; assert.strictEqual(same, 0, `${same} old frames left`); });
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
