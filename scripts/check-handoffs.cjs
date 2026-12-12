// Run with URL=http://127.0.0.1:5403/ against a local production preview.
// CROW=1 W=1024 follows the farm through a natural bird visit, using a pinch
// centred on the working circuit. No forced spawn, time manipulation or replay.
// No quick hints, no replay and no lookup of the solution. Touch the actual
// visible HUD targets. STATIONS=1 also uses a projected post for the deliberately
// crossed first wire and projected buttons to test an early press before the hints.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const assert = require('node:assert/strict');
const url = new URL(process.env.URL || 'http://127.0.0.1:5403/');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && !url.search);

async function run(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  const wait = ms => page.waitForTimeout(ms);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + width + '.jpg', quality: 92 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  const center = async selector => {
    const el = page.locator(selector);
    await el.waitFor({ state: 'visible', timeout: 10000 });
    const r = await el.boundingBox();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    assert.ok(x >= 12 && x <= width - 12 && y >= 12 && y <= height - 12, selector);
    return { x, y };
  };
  const tap = async selector => {
    const p = await center(selector);
    await page.touchscreen.tap(p.x, p.y);
    await wait(420);
  };
  const ready = async () => {
    await page.waitForFunction(() => Number(document.querySelector('.hints').style.opacity) > 0.9, null, { timeout: 13000 });
  };
  const wire = async (cross = false) => {
    await ready();
    const a = await center('.halo.a'), b = await center('.halo.b');
    if (cross) {
      const other = await page.evaluate(() => {
        const g = window.__game;
        return g.stage.project(g.map.cart.terminal('b').attachPoint());
      });
      b.x = other.x;
      b.y = other.y;
    }
    await touch('touchStart', a);
    for (let i = 1; i <= 14; i++) {
      const f = i / 14;
      await touch('touchMove', { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      await wait(26);
    }
    await touch('touchEnd');
    await wait(600);
  };
  const listen = id => page.waitForFunction(key => window.lines.includes(key), id, { timeout: 15000 });
  const open = async name => {
    await page.goto(url.href);
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 90000 });
    await wait(900);
    await page.evaluate(() => {
      window.lines = [];
      window.atSpeech = {};
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const clip = [...__game.voice.clips].find(([, v]) => v === this.buffer);
        if (clip) {
          const id = clip[0].split('--')[0];
          window.lines.push(id);
          if (id === 'lookAround' || id === 'cartAsk') {
            const { stage, map } = __game;
            const point = id === 'lookAround' ? map.attention : map.focused?.spot;
            window.atSpeech[id] = stage.settled && !!point && stage.inView(point, 30);
          }
        }
        return start.apply(this, args);
      };
    });
    if (name === 'lab') return;
    await tap('.map-btn');
    await tap('.map-card[data-map=' + name + ']');
    await page.waitForFunction(k => __game.hud.level.id === k, name, { timeout: 60000 });
  };
  try {
    if (process.env.STATIONS) {
      await open('lab');
      await wire();
      await wire();
      await tap('.next');
      assert.equal(await page.evaluate(() => __game.hud.level.id), 'fan');
      await tap('.map-btn');
      await tap('.map-card[data-map=lab]');
      assert.ok(await page.evaluate(() => __game.world.wires.length === 2 && __game.world.parts.some(p => p.kind === 'bulb')));
      console.log(width, 'PASS first lamp → fan → original table');
    } else {
      await open('farm');
      await ready();
      await tap('.group[data-group=wind] .part-btn');
      await tap('.variant[aria-label="Вентилятор"]');
      await wire();
      await wire();
      // A stray touch during the reward must not cancel the next invitation.
      if (width === 1024) {
        await listen('cowHappy');
        await page.touchscreen.tap(810, 620);
      }
      await listen('lookAround');
      assert.ok(await page.evaluate(() => atSpeech.lookAround && __game.map.score[0] === 1));
      await ready();
      await shot('choose');
      if (process.env.CROW) {
        assert.equal(width, 1024);
        const { origin, scale } = await page.evaluate(() => {
          const { stage, map, world } = __game;
          return { origin: stage.project(world.wires[0].midpoint()), scale: 60 / stage.pixelsPerUnit(map.needs[0].spot) };
        });
        const x = Math.max(136, Math.min(895, origin.x)), y = Math.max(195, Math.min(583, origin.y));
        const pinch = (type, x, y, r) => cdp.send('Input.dispatchTouchEvent', {
          type, touchPoints: r ? [{ x: x - r, y, id: 1 }, { x: x + r, y, id: 2 }] : [],
        });
        await pinch('touchStart', x, y, 65);
        for (let i = 1; i <= 28; i++) {
          const t = i / 28;
          await pinch('touchMove', x + t * (512 - x + (x - origin.x) * scale),
            y + t * (385 - y + (y - origin.y) * scale), 65 * (1 + t * (scale - 1)));
          await wait(36);
        }
        await pinch('touchEnd');
        await page.waitForFunction(() => lines.includes('crowSneak'), null, { timeout: 88000 });
        await wait(550);
        assert.ok(await page.evaluate(() => __game.map.pest.target && __game.stage.inView(__game.map.pest.target, 12) &&
          document.querySelector('.mission img').hidden && document.querySelector('.mission h3').textContent.includes('ворону')));
        await shot('natural');
        await tap('.hints.is-pointing .halo.a');
        await listen('crowScared');
        assert.deepEqual(errors, []);
        console.log(width, 'PASS normal visit → bird visible → tap → bird scared');
        return;
      }
      await tap('.hints.is-pointing .halo.a');
      await listen('gateStuck');
      await wait(1600);
      assert.ok(await page.evaluate(() => __game.map.focused?.ask === 'gateStuck' && !__game.map.attention));
      await shot('gate');
      console.log(width, 'PASS fan → visible bubble → gate');
    }
    await open('factory');
    await ready();
    await shot('firstPanel');
    for (let i = 0; i < 20; i++) {
      await ready();
      await tap('.halo.a');
      await wait(800);
      if (await page.evaluate(() => __game.map.score[0] === 1)) break;
    }
    await listen('cartAsk');
    assert.ok(await page.evaluate(() => atSpeech.cartAsk && __game.stage.inView(__game.map.focused.critter.bubble.position, 14)));
    await ready();
    await shot('lever');
    await tap('.group[data-group=special] .part-btn');
    const lever = '.flyout.is-open .variant.is-suggested';
    assert.match(await page.locator(lever).getAttribute('aria-label', { timeout: 4000 }), /Переключатель/);
    await shot('drawer');
    await tap(lever);
    await ready();
    await shot('wire');
    const cross = !!process.env.STATIONS;
    await wire(cross);
    assert.match(await page.locator('.mission h3').textContent(), /второй провод/);
    await wire();
    await ready();
    assert.match(await page.locator('.mission h3').textContent(), cross ? /оранжевую/ : /зелёную/);
    await shot(cross ? 'orange' : 'green');
    await tap('.halo.a');
    await wait(1100);
    assert.ok(await page.evaluate(() => __game.stage.inView(__game.map.cart.cartAt(), 10)));
    await shot('moving');
    await listen('cartHappy');
    await wait(1200);
    await shot('arrival');
    assert.ok(await page.evaluate(() => {
      const { map, stage } = __game;
      return map.score[0] === 2 && stage.inView(map.cart.cartAt(), 10) &&
        map.toys.some(t => stage.inView(t.m.position, 10));
    }));
    await listen('latheAsk');
    await ready();
    await shot('lathe');
    console.log(width, 'PASS tiles → lever → two wires →', cross ? 'orange' : 'green', '→ visible load → lathe');
    if (cross) {
      for (let i = 0; i < 2; i++) {
        await ready();
        await tap('.group[data-group=special] .part-btn');
        await tap('.flyout.is-open .variant.is-suggested');
        await wait(1700);
      }
      await listen('latheHappy');
      const buttons = () => page.evaluate(() => [0, 1].map(i => {
        const { stage, map } = __game;
        const p = map.press;
        const { x, y } = stage.project(p.root.localToWorld(p.buttonPoint(i)));
        return { x, y, id: i + 1 };
      }));
      const fingers = pts => cdp.send('Input.dispatchTouchEvent', { type: pts.length ? 'touchStart' : 'touchEnd', touchPoints: pts });
      await page.waitForFunction(() => __game.map.focused?.ask === 'press2Ask' && __game.stage.settled);
      assert.ok(await page.evaluate(() => !lines.includes('press2Ask') && !__game.hint));
      await shot('inbound');
      await fingers(await buttons());
      await wait(1850);
      await fingers([]);
      assert.ok(await page.evaluate(() => __game.map.press.strokes > 0 && !__game.map.passed[1] && !lines.includes('press2Ask')));
      await listen('press2Ask');
      assert.ok(await page.evaluate(() => {
        const m = __game.map;
        return m.toys.some(t => t.stage === 1 && t.transfer === 1 &&
          Math.abs(t.m.position.x - m.press.root.position.x) < 0.02 &&
          Math.abs(t.m.position.z - m.press.root.position.z + 0.525) < 0.01);
      }));
      await ready();
      const a = await center('.halo.a'), b = await center('.halo.b');
      assert.ok(b.x - a.x > 90);
      assert.equal(await page.locator('.trail path').getAttribute('d'), '');
      await shot('both');
      await fingers([{ ...a, id: 1 }]);
      await wait(650);
      assert.ok(await page.evaluate(() => __game.map.press.held[0] && !__game.map.press.held[1] &&
        document.querySelector('.second-hand').style.opacity === '1' && Number(document.querySelector('.hints').style.opacity) > 0.9));
      await shot('oneHeld');
      await fingers([]);
      await wait(1550);
      await fingers([{ ...a, id: 1 }, { ...b, id: 2 }]);
      await page.waitForFunction(() => __game.map.score[0] === 4, null, { timeout: 7000 });
      await fingers([]);
      await listen('press2Happy');
      console.log(width, 'PASS empty strokes → arrival → one finger → release → two hands → stamped');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(width, await page.evaluate(() => [window.lines, document.querySelector('.mission')?.textContent, window.atSpeech]));
    await shot('failed');
    throw e;
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  try {
    for (const [w, h] of [[1024, 768], [390, 844]].filter(([w]) => process.env.CROW ? w === 1024 : !process.env.W || w === +process.env.W)) await run(browser, w, h);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
