// Run with URL=http://127.0.0.1:5403/ against a local production preview.
// No quick hints, no replay and no lookup of the solution. Touch the actual
// visible HUD targets. Read game state only to check what the player sees.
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
  const wire = async () => {
    await ready();
    const a = await center('.halo.a'), b = await center('.halo.b');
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
    await tap('.map-btn');
    await tap('.map-card[data-map=' + name + ']');
    await page.waitForFunction(k => __game.hud.level.id === k, name, { timeout: 60000 });
  };
  try {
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
    await tap('.hints.is-pointing .halo.a');
    await listen('gateStuck');
    await wait(1600);
    assert.ok(await page.evaluate(() => __game.map.focused?.ask === 'gateStuck' && !__game.map.attention));
    await shot('gate');
    console.log(width, 'PASS fan → visible bubble → gate');

    await open('factory');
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
    await wire();
    assert.match(await page.locator('.mission h3').textContent(), /второй провод/);
    await wire();
    await ready();
    assert.match(await page.locator('.mission h3').textContent(), /зелёную/);
    await tap('.halo.a');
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
    console.log(width, 'PASS tiles → lever → two wires → green → visible load → lathe');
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
    for (const [w, h] of [[1024, 768], [390, 844]]) await run(browser, w, h);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
