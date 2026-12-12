// Local production preview. Disposable profile. Real gestures for both experiments.
// Album navigation uses taps. The last checks build test circuits through __game.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const assert = require('node:assert/strict');
const url = new URL(process.env.URL || 'http://127.0.0.1:5403/');
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  try {
    const page = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 1024, height: 768 },
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const wait = (t) => page.waitForTimeout(t);
    const tap = async (sel) => {
      await page.locator(sel).first().tap({ timeout: 8000 });
      await wait(550);
    };
    const snap = async (tag) => {
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + tag + '.jpg', quality: 90 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    };
    await page.goto(url.href);
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('.offline-status').textContent.includes('✓'), null, {
      timeout: 90000,
    });
    await page.context().setOffline(true);
    // Every locked sticker needs a visible, illustrated action, including variants.
    await tap('.album-btn');
    const audit = await page.evaluate(() => {
      const ids = [],
        bad = [];
      for (const tab of ['lab', 'machine', 'farm', 'city', 'factory']) {
        document.querySelector('.album-tab[data-page="' + tab + '"]').click();
        for (const button of document.querySelectorAll('.sticker')) {
          ids.push(button.dataset.id);
          if (button.classList.contains('is-got')) continue;
          button.click();
          const go = document.querySelector('.sticker-go');
          if (
            !go?.querySelector('span')?.textContent ||
            [...go.querySelectorAll('img')].some((img) => !img.getAttribute('src'))
          )
            bad.push(button.dataset.id);
        }
      }
      return { ids, bad, total: __game.album.total };
    });
    assert.deepEqual(audit.bad, []);
    assert.equal(new Set(audit.ids).size, audit.total);
    assert.equal(audit.ids.length, audit.total);
    console.log('Sticker routes', audit.total);
    await page.reload();
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 60000 });
    await page.evaluate(() => {
      window.lines = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        const clip = [...__game.voice.clips].find(([, v]) => v === this.buffer);
        if (clip) window.lines.push(clip[0]);
        return start.apply(this, a);
      };
    });
    const cdp = await page.context().newCDPSession(page);
    const hit = async (kind) =>
      page.evaluate((kind) => {
        const g = __game,
          p = g.world.parts.find((p) => p.kind === kind);
        const local = kind === 'dynamo' ? p.knobPoint() : p.root.position.clone().set(0, 0.42, 0);
        const v = g.stage.project(p.root.localToWorld(local));
        return { x: v.x, y: v.y };
      }, kind);
    for (const [width, height] of [
      [1024, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await wait(700);
      await tap('.mach-btn');
      await snap('workshop' + width);
      await tap('.try-power');
      await wait(950);
      const sw = await hit('switch');
      await page.touchscreen.tap(sw.x, sw.y);
      await wait(1400);
      await snap('cell' + width);
      assert.equal(await page.locator('[data-study=battery].observed').count(), 1);
      const lamp = await hit('bulb');
      await page.touchscreen.tap(lamp.x, lamp.y);
      await wait(450);
      assert.equal(await page.evaluate(() => __game.world.parts[1].color), 'red');
      await tap('[data-study=dynamo]');
      await wait(1200);
      assert.equal(await page.evaluate(() => __game.world.parts[1].color), 'red');
      const start = await hit('dynamo');
      const center = await page.evaluate(() => {
        const p = __game.world.parts[0];
        const pt = p.knobPoint();
        pt.x -= 0.62;
        return __game.stage.project(p.root.localToWorld(pt)).x;
      });
      const r = start.x - center;
      const touch = (type, t) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints:
            type === 'touchEnd' ? [] : [{ x: center + r * Math.cos(t), y: start.y + r * 0.82 * Math.sin(t) }],
        });
      await touch('touchStart', 0);
      for (let i = 1; i <= 42; i++) {
        await touch('touchMove', i * 0.35);
        await wait(22);
      }
      await touch('touchEnd', 0);
      const volts = await page.evaluate(() => __game.world.parts[0].volts);
      console.log(width, volts);
      await snap('spin' + width);
      assert.ok(volts > 1.2);
      await page.waitForSelector('[data-study=dynamo].observed', { timeout: 12000 });
      assert.equal(await page.locator('.study-controls .observed').count(), 2);
      await snap('coast' + width);
      await tap('[data-study=repeat]');
      assert.equal(await page.locator('.study-controls .observed').count(), 0);
      await tap('[data-study=back]');
      await tap('.mach-btn');
      await tap('.try-light');
      await wait(800);
      const arm = await hit('switch');
      await page.touchscreen.tap(arm.x, arm.y);
      await wait(1100);
      await snap('sensor' + width);
      assert.ok(await page.evaluate(() => __game.world.parts.find((p) => p.kind === 'lightSensor').closed));
      await tap('[data-study=back]');
    }
    const lines = await page.evaluate(() => window.lines);
    console.log(lines);
    for (const key of ['tapSwitch', 'crank', 'win'])
      assert.ok(
        lines.some((x) => x.split('--')[0] === key),
        key,
      );

    const album = async (tab, id) => {
      await tap('.album-btn');
      await tap('[data-page="' + tab + '"]');
      await tap('.sticker[data-id="' + id + '"]');
      await snap('clue-' + id.replace(':', '-'));
      await tap('.sticker-go');
    };
    await album('lab', 'led:blue');
    assert.equal(await page.locator('.variant.is-wanted').getAttribute('aria-label'), 'Синий светодиод');
    await snap('drawer');
    await page.evaluate(() => __game.hud.toggleGroup(null));
    await album('machine', 'machine:m-paint');
    await wait(1000);
    assert.equal(await page.evaluate(() => __game.hud.level.id), 'm-paint');
    await page.evaluate(() => {
      const g = __game;
      const [s, t, ...rest] = g.world.parts;
      for (const p of [t, rest.at(-1)]) for (const k of ['a', 'b']) g.connect(s.terminal(k), p.terminal(k));
    });
    await page.waitForFunction(
      () =>
        __game.world.parts.some((p) => p.kind === 'pipe' && p.fill > 0 && !p.filled) &&
        !__game.world.parts.at(-1).painting,
      null,
      { timeout: 6000 },
    );
    await snap('paint');
    await page.waitForFunction(() => __game.world.parts.at(-1).painting);
    await wait(1000);
    await page.setViewportSize({ width: 1024, height: 768 });
    await wait(600);
    await album('farm', 'farm:pig');
    await page.waitForFunction(() => __game.map?.focused?.ask === 'pigThirsty');
    await wait(1600);
    await snap('pig');
    await album('city', 'city:tram');
    await page.waitForFunction(() => __game.map?.focused?.ask === 'tramAsk');
    await album('factory', 'factory:paint');
    await page.waitForFunction(() => __game.map?.focused?.ask === 'boxAsk');
    assert.deepEqual(await page.evaluate(() => __game.map.score), [0, 11]);
    await wait(2600);
    await page.evaluate(() => {
      const g = __game,
        m = g.map;
      m.setPhase('evening', false);
      m.needs.slice(0, 8).forEach((n) => (n.done = true));
      m.visitSticker('paint');
      const p = m.pipes;
      for (let i = 0; i < 40 && !p.closed; i++) {
        const at = p.hintPoint();
        if (!at) break;
        p.tap(null, p.root.localToWorld(at));
      }
      if (!p.closed) throw Error('pipe puzzle did not open');
      console.log('Using pre-wired factory supply');
    });
    await page.waitForFunction(() => __game.map.booth.painting, null, { timeout: 6000 });
    await wait(1700);
    await snap('factory-pipes');
    console.log(
      await page.evaluate(() => [__game.map.pipes.reach, __game.map.pipes.flowing, __game.map.booth.painting]),
    );
    assert.ok(await page.evaluate(() => __game.map.pipes.flowing && __game.map.booth.painting));
    await page.evaluate(() => {
      const m = __game.map,
        p = m.pipes;
      for (let i = 0; i < 4 && p.closed; i++) p.tap(null, p.root.localToWorld(p.cellAt(p.grid.in.cell)));
    });
    await wait(4200);
    await snap('factory-break');
    await page.setViewportSize({ width: 390, height: 844 });
    await wait(2200);
    await snap('factory-break390');
    assert.ok(await page.evaluate(() => __game.stage.pixelsPerUnit(__game.map.pipes.root.position) > 42));
    assert.ok(await page.evaluate(() => !__game.map.pipes.flowing && !__game.map.booth.painting));

    // Isolated circuits in the disposable profile. Idle controls must not earn a sticker.
    await page.evaluate(() => {
      const g = __game,
        m = g.map;
      g.connect(m.board.terminal('triangle+'), m.robot.terminal('a'));
      g.connect(m.board.terminal('triangle-'), m.robot.terminal('b'));
    });
    await page.waitForFunction(() => __game.album.has('socketBoard'), null, { timeout: 4500 });
    await page.evaluate(() => {
      const g = __game,
        w = g.world;
      g.startLevel(g.FREE_PLAY);
      w.clear();
      const panel = w.addPart('panel', -4, -2),
        stick = w.addPart('reverser', 1, -2),
        s = w.addPart('battery', 5, -2);
      const a = w.addPart('bulb', -4, 2),
        b = w.addPart('bulb', 1, 2);
      for (const [k, p, q] of [
        ['a', 'p0', 'p'],
        ['b', 'm0', 'n'],
      ]) {
        g.connect(panel.terminal(p), a.terminal(k));
        g.connect(s.terminal(k), stick.terminal(q));
        g.connect(stick.terminal(k), b.terminal(k));
      }
    });
    await wait(1300);
    assert.ok(await page.evaluate(() => !__game.album.has('reverser') && !__game.album.has('panel')));
    await page.evaluate(() => {
      const w = __game.world,
        [panel, stick] = w.parts;
      panel.on[0] = true;
      stick.pos = 1;
      stick.closed = true;
      w.markDirty();
    });
    await page.waitForFunction(() => __game.album.has('reverser') && __game.album.has('panel'), null, {
      timeout: 4500,
    });

    assert.deepEqual(errors, []);
    console.log('PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
