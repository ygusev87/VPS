// Production preview, disposable browser profile. Start offline after installation.
// The fixture sets a city in progress and advances the factory to its final phase.
// Use finger-robot.cjs separately to exercise the machines themselves.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const url = new URL(process.env.URL || 'http://127.0.0.1:4173/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));

async function run(browser) {
  const page = await browser.newPage({
    viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('requestfailed', r => errors.push(r.url()));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  const wait = ms => page.waitForTimeout(ms);
  const tap = async selector => {
    await page.locator(selector).first().tap({ timeout: 12000 });
    await wait(300);
  };
  async function ready() {
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('.offline-status').textContent.includes('Можно'), null, { timeout: 90000 });
    await wait(1200);
  }
  async function snap(name) {
    if (process.env.FRAMES) await page.screenshot({ path: process.env.FRAMES + '/' + name + '.jpg', quality: 92 });
  }
  const size = async (width, height) => {
    await page.setViewportSize({ width, height });
    await wait(600);
  };
  const fits = selector => page.evaluate(sel => [...document.querySelectorAll(sel)].every(el => {
    const r = el.getBoundingClientRect();
    return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  }), selector);
  const state = () => page.evaluate(() => {
    const g = window.__game, toys = [], vans = [];
    g.map.scenery.traverse(o => {
      if (o.name === 'shop-bear') toys.push([o.userData.paint, o.position.toArray()]);
      if (o.name === 'shop-lorry') vans.push(o.visible);
    });
    return { toys, vans, saved: localStorage.getItem('electro-table:shop'), score: g.map.score, wires: g.world.wires.length,
      table: JSON.parse(localStorage.getItem('electro-table:city')).table };
  });
  await page.goto(url.href);
  await ready();
  await page.context().setOffline(true);
  await page.reload();
  await ready();
  await page.evaluate(() => {
    window.takes = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const entry = [...__game.voice.clips].find(([, buffer]) => this.buffer === buffer);
      if (entry) {
        window.takes.push(entry[0]);
        if (entry[0] === 'factoryDone') window.expectedEnd = this.context.currentTime + this.buffer.duration;
        if (entry[0] === 'bearChoose') window.promptTime = this.context.currentTime;
      }
      return start.apply(this, args);
    };
    const done = Array(14).fill(false);
    done[0] = true;
    localStorage.setItem('electro-table:city', JSON.stringify({
      state: { phase: 'day', day: 1, done, layout: 3 },
      table: { parts: [{ kind: 'switch', x: 14, z: 9 }, { kind: 'bulb', x: 17, z: 9 }],
        wires: [{ a: [0, 'a'], b: [1, 'b'] }] },
    }));
  });
  const heard = async id => page.waitForFunction(key => window.takes.includes(key), id, { timeout: 10000 });
  await tap('[data-v=map]');
  await tap('[data-map=city]');
  await page.waitForFunction(() => __game.hud.level.id === 'city');
  const before = await state();
  assert.deepEqual(before.score, [1, 14]);
  assert.equal(before.wires, 1);
  assert.deepEqual(before.toys, []);
  await tap('.album-btn');
  assert.equal(await page.locator('.bear-choice, .postcard').count(), 0);
  await tap('.album-sheet .sheet-close');
  await tap('[data-v=map]');
  await tap('[data-map=factory]');
  await page.waitForFunction(() => __game.hud.level.id === 'factory');
  await page.evaluate(() => {
    const m = __game.map;
    m.needs.forEach(n => n.done = true);
    m.setPhase('done');
  });
  await heard('bearChoose');
  assert.ok(await page.evaluate(() => window.promptTime >= window.expectedEnd), 'let the factory farewell finish');
  for (const [w, h] of [[1024, 768], [568, 320], [320, 568], [390, 844]]) {
    await size(w, h);
    await snap('choices-' + w);
    assert.ok(await fits('.map-done button'), 'choice buttons ' + w);
  }
  await tap('.map-done [data-paint=sky]');
  await heard('bearRide');
  await page.waitForFunction(() => __game.map.scenery.getObjectByName('shop-lorry')?.position.x > 49);
  const riding = await state();
  assert.equal(riding.toys.length, 1);
  assert.equal(riding.toys[0][0], 'sky');
  assert.deepEqual(riding.vans, [true]);
  assert.ok(riding.toys[0][1][2] > -19);
  const spin = () => page.evaluate(() => {
    const wheels = [];
    __game.map.scenery.getObjectByName('shop-lorry').traverse(o => {
      if (o.name.startsWith('wheel-')) wheels.push(o.rotation.x);
    });
    return wheels;
  });
  const turning = await spin();
  assert.equal(turning.length, 4);
  assert.ok(turning.every(x => Number.isFinite(x) && x > 0));
  await snap('on-board');
  await heard('bearArrive');
  await page.waitForSelector('.trip-repeat:not([hidden])');
  await snap('arrived');
  const arrived = await state();
  assert.equal(arrived.saved, 'sky');
  assert.deepEqual(arrived.toys, [['sky', [50.35, 0.36, -20.21]]]);
  assert.deepEqual(arrived.vans, [false]);
  assert.ok((await spin()).every((x, i) => x > turning[i]));
  assert.deepEqual(arrived.table, before.table);
  assert.deepEqual(arrived.score, before.score);
  await size(1024, 768);
  assert.ok(await fits('.shop-trip button'));
  await tap('.trip-repeat');
  assert.deepEqual((await state()).vans, [true]);
  await tap('.trip-play');
  assert.deepEqual((await state()).vans, []);
  await tap('.album-btn');
  await snap('postcard');
  await tap('.postcard');
  await page.waitForSelector('.shop-trip');
  assert.equal((await state()).toys.length, 1);
  await tap('.trip-play');
  await size(390, 844);
  await tap('.album-btn');
  await tap('.album-tab[data-page=factory]');
  await snap('postcard-phone');
  await tap('.album-sheet [data-paint=mint]');
  await page.waitForSelector('.shop-trip');
  assert.equal((await state()).saved, 'mint');
  await page.reload();
  await ready();
  const after = await state();
  assert.deepEqual(after.toys, [['mint', [50.35, 0.36, -20.21]]]);
  assert.deepEqual(after.vans, []);
  assert.deepEqual(after.score, before.score);
  assert.deepEqual(after.table, before.table);
  assert.equal(after.wires, 1);
  assert.deepEqual(errors, []);
  console.log('Offline delivery, 3 recorded cues, replay, colour change, reload, city score and wiring passed');
}

(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
