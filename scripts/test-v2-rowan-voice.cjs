// Rowan's recorded voice in a real browser: his takes play through the cutscene
// and a seed handoff, go on after the caption is typed, stop on the next beat and
// on Skip, work offline once heard, and fall back to blips when a file is missing.
// Chrome runs with --mute-audio, so the sound engine is live but nothing is heard.
//   scripts/build.sh && PLAYWRIGHT_MODULE=… node scripts/test-v2-rowan-voice.cjs
// It serves _site itself, on 127.0.0.1 only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const SITE = path.join(__dirname, '../_site');
const SHOTS = process.env.EVIDENCE_DIR;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = path.normalize(path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (p.endsWith(path.sep)) p += 'index.html';
  if (!p.startsWith(SITE + path.sep) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'], executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const results = [];
  async function open(size, opts = {}) {
    const ctx = await browser.newContext({ viewport: size, hasTouch: size.width < 900, ...opts });
    await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
    await ctx.addInitScript(() => { window.__dwAI = false; window.__dwRotate = false; window.__dwHandoff = true; window.__dwVersion = 0; });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    return { ctx, page, errors };
  }
  const takes = (page) => page.evaluate(() => (window.__dwAudioLog || []).filter((e) => e.kind === 'take'));
  // waits for the n-th take to have played (and says which)
  const played = async (page, n) => {
    await page.waitForFunction((k) => (window.__dwAudioLog || []).filter((e) => e.kind === 'take' && e.name === 'play').length >= k, n, { timeout: 4000 });
    return (await takes(page)).filter((e) => e.name === 'play')[n - 1];
  };
  const beat = (page, id) => page.waitForFunction((b) => document.querySelector('.cutscene')?.dataset.beat === b, id, { timeout: 4000 });
  const tap = (page) => page.locator('.cs__cap-t').click();
  async function check(label, fn) {
    try { const note = await fn(); results.push(true); console.log(`pass ${label}${note ? `: ${note}` : ''}`); }
    catch (e) { results.push(false); console.error(`FAIL ${label}: ${e.stack || e}`); }
  }
  const SIZES = [['laptop', { width: 1280, height: 800 }], ['phone', { width: 844, height: 390 }]];
  const cutscene = ([name, size], reduced) => check(`${name}${reduced ? ' reduced motion' : ''}: cutscene, then the Level 1 handoff`, async () => {
    const { ctx, page, errors } = await open(size, { reducedMotion: reduced ? 'reduce' : 'no-preference' });
    try {
      await page.goto(`${BASE}v2/`);
      await page.getByRole('button', { name: 'Begin' }).click();
      const seen = [(await played(page, 1)).file];
      // the caption is typed in under a second; the take goes on
      await page.waitForFunction(() => document.querySelector('.cs__cap-t').textContent.endsWith('And you are?'));
      await page.waitForTimeout(250);
      assert.deepEqual((await takes(page)).map((e) => e.name), ['play'], 'typing ended, he is still talking');
      await page.locator('#player-name').fill('Zebedee');
      await page.getByRole('button', { name: 'Enter the garden' }).click();
      let n = 1;
      for (const id of ['garden', 'helpers', 'dinner', 'drift', 'almanac', 'how']) {
        await beat(page, id);
        n += 1;
        seen.push((await played(page, n)).file);
        const log = await takes(page);
        assert.equal(log.filter((e) => e.name === 'stop' || e.name === 'end').length, n - 1, `${id}: the line before it is over`);
        if (!reduced) { await tap(page); assert.equal((await takes(page)).at(-1).name, 'play', `${id}: finishing the typing doesn't cut him`); }
        if (id === 'almanac') await page.waitForSelector('.cs__flip.is-flipped'); // it turns over by itself; a tap before that would turn it, after that would go on
        await tap(page);
      }
      await beat(page, 'go');
      seen.push((await played(page, n + 1)).file);
      assert.equal(new Set(seen).size, 8, 'eight different lines');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cutscene-end-${name}.png`) });
      await page.getByRole('button', { name: 'Start Level 1' }).click();
      const hand = await played(page, n + 2);
      assert.match(hand.file, /^tomatoes-and-lettuce/);
      await page.waitForTimeout(400);
      assert.equal((await takes(page)).at(-1).name, 'play', 'nothing cuts the handoff line');
      await page.locator('.ho__next').click();
      assert.equal((await takes(page)).at(-1).name, 'stop', 'the toss stops it');
      const log = await takes(page);
      assert.equal(log.filter((e) => e.name === 'fallback').length, 0, 'no blips');
      assert.doesNotMatch(JSON.stringify(await page.evaluate(() => [window.__dwAudioLog, performance.getEntriesByType('resource').map((r) => r.name)])), /Zebedee/, 'the name goes nowhere');
      assert.deepEqual(errors, []);
      return `${log.filter((e) => e.name === 'play').length} takes`;
    } finally { await ctx.close(); }
  });
  const all = [
    ...SIZES.map((s) => cutscene(s, false)),
    cutscene(SIZES[0], true),
    check('Skip and Escape stop him, and nothing speaks afterwards', async () => {
      const { ctx, page, errors } = await open(SIZES[0][1]);
      try {
        await page.goto(`${BASE}v2/`);
        await page.getByRole('button', { name: 'Begin' }).click();
        await played(page, 1);
        await page.locator('.cs__skip').click();
        await page.waitForTimeout(1200);
        assert.deepEqual((await takes(page)).map((e) => e.name), ['play', 'stop']);
        await page.getByRole('button', { name: 'Replay' }).click();
        await page.keyboard.press('Escape'); // at once: the take may still be loading
        await page.waitForTimeout(1200);
        assert.equal((await takes(page)).at(-1).name, 'stop');
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    }),
    check('muting stops the line; unmuting does not bring it back', async () => {
      const { ctx, page, errors } = await open(SIZES[0][1]);
      try {
        await page.goto(`${BASE}v2/`);
        await page.getByRole('button', { name: 'Begin' }).click();
        await played(page, 1);
        await page.evaluate(async () => { const a = await import('./audio/index.js'); a.setMuted(true); a.setMuted(false); });
        await page.waitForTimeout(800);
        assert.deepEqual((await takes(page)).map((e) => e.name), ['play', 'stop']);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    }),
    check('a missing file: blips, no error', async () => {
      const { ctx, page, errors } = await open(SIZES[1][1]);
      try {
        await ctx.route('**/*.mp3', (r) => r.fulfill({ status: 404, body: '' }));
        await page.goto(`${BASE}v2/`);
        await page.getByRole('button', { name: 'Begin' }).click();
        await page.waitForFunction(() => window.__dwAudioLog.some((e) => e.kind === 'take'));
        assert.deepEqual((await takes(page)).map((e) => e.name), ['fallback']);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    }),
    check('dinner: the verdict is spoken, the bowls wait for it, the credit is there', async () => {
      const { ctx, page, errors } = await open(SIZES[0][1]);
      try {
        await page.goto(`${BASE}v2/?screen=map`);
        await page.evaluate(() => {
          const levels = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`level-${n}`, { stars: 3, fooled: false, caught: true }]));
          levels['level-1'] = { stars: 1, fooled: true, caught: false };
          levels['level-2'] = { stars: 1, fooled: true, caught: false };
          window.__save = { name: 'Zebedee', levels, guide: [], introSeen: true };
        });
        // render the ending with a made-up save, sound on
        await page.mouse.click(5, 5);
        const spoken = await page.evaluate(async () => {
          const [{ renderEnding }, { LEVELS, MAP }, audio] = await Promise.all([import('./ui/ending.js'), import('./levels/index.js'), import('./audio/index.js')]);
          renderEnding(document.getElementById('app'), { progress: window.__save, map: MAP, levels: LEVELS, onBack() {}, name: 'Zebedee' });
          const line = document.querySelector('.stew__say').textContent;
          return { line, s: audio.voiceLength('rowan', line) };
        });
        assert.equal(spoken.line, 'A good pot. I missed the tomatoes and the basil.');
        const t = await played(page, 1);
        assert.equal(t.file.split(' ').length, 3, 'three phrases, joined');
        assert.ok(Math.abs(t.s - spoken.s) < 0.25, `manifest ${spoken.s}s, real ${t.s}s`);
        await page.waitForFunction(() => window.__dwAudioLog.some((e) => e.kind === 'take' && e.name === 'end'), null, { timeout: 8000 });
        const credit = page.getByText("Rowan's voice: elevenlabs.io");
        await credit.scrollIntoViewIfNeeded();
        assert.ok(await credit.isVisible());
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ending-credit.png') });
        assert.deepEqual(errors, []);
        return `"${spoken.line}" ${t.s}s`;
      } finally { await ctx.close(); }
    }),
  ];
  await Promise.all(all);
  // last, on its own: it shuts the server
  await check('offline: a line heard once plays again from the service worker; the page keeps going without the others', async () => {
      const { ctx, page } = await open(SIZES[0][1]);
      try {
        await page.goto(`${BASE}v2/`);
        await page.evaluate(async () => { await navigator.serviceWorker.register('../sw.js'); await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
        const heard = await page.evaluate(async () => {
          const { recordingFor } = await import('./audio/rowan.js');
          const { BEATS } = await import('./ui/cutscene.js');
          window.__f = (i) => `./audio/rowan/${recordingFor(BEATS[i].text)[0].file}`;
          return (await fetch(window.__f(0))).ok;
        });
        assert.ok(heard);
        await page.waitForTimeout(300);
        await new Promise((r) => { server.close(r); server.closeAllConnections(); }); // really offline
        const off = await page.evaluate(async () => {
          const r = await fetch(window.__f(0));
          const c = new OfflineAudioContext(1, 44100, 44100);
          const b = await c.decodeAudioData(await r.arrayBuffer());
          return { s: b.duration, other: await fetch(window.__f(4)).then(() => 'served', () => 'refused') };
        });
        assert.ok(off.s > 2);
        assert.equal(off.other, 'refused');
      } finally { await ctx.close(); }
  });
  await browser.close();
  server.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
