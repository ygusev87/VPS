// Run against a local production preview with an isolated, disposable profile.
// URL=http://127.0.0.1:4173/ PLAYWRIGHT=... CHROME=... node scripts/upgrade-check.cjs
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
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('requestfailed', r => {
    if (new URL(r.url()).origin === url.origin) errors.push(r.url() + ' ' + r.failure()?.errorText);
  });
  const wait = ms => page.waitForTimeout(ms);
  const tap = async selector => {
    await page.locator(selector).first().tap();
    await wait(420);
  };
  const ready = async () => {
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('.offline-status').textContent.includes('Можно'), null, { timeout: 90000 });
    await wait(1800);
  };
  await page.goto(url.href);
  await ready();
  await page.context().setOffline(true);
  await page.reload();
  await ready();

  // Observe the real Web Audio sources. A fallback utterance or fetch alone doesn't count.
  await page.evaluate(() => {
    window.takes = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const entry = [...__game.voice.clips].find(([, buffer]) => this.buffer === buffer);
      if (entry) window.takes.push(entry[0]);
      return start.apply(this, args);
    };
  });
  const heard = async id => {
    await page.waitForFunction(key => window.takes.includes(key), id, { timeout: 12000 });
    console.log('Played offline', id);
  };
  const cdp = await page.context().newCDPSession(page);
  async function drag(a, b) {
    for (let i = 0; i <= 14; i++) {
      const x = a.x + (b.x - a.x) * i / 14;
      const y = a.y + (b.y - a.y) * i / 14;
      await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }] });
      await wait(24);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(350);
  }
  const post = (i, k) => page.evaluate(([i, k]) => {
    const g = window.__game;
    return g.stage.project(g.world.parts[i].terminal(k).attachPoint());
  }, [i, k]);
  for (const k of ['a', 'b']) await drag(await post(0, k), await post(1, k));
  console.log('Wired', await page.evaluate(() => [__game.world.parts.map(p => [p.kind, p.state.level]), __game.world.wires.length]));
  const lit = () => page.waitForFunction(() => __game.world.wires.length === 2 && Math.abs(__game.world.parts[1].state.level) > 0.5);
  await lit();
  await wait(2500);
  await tap('.inv-btn');
  await tap('.inv-new');
  const saved = () => page.evaluate(() => ['inventions', 'table'].map(k => localStorage.getItem('electro-table:' + k)));
  const before = await saved();
  assert.ok(before.every(Boolean));
  await tap('.inv-repair');
  await heard('repairChoose');
  await page.waitForFunction(() => __game.hint?.phrase === 'repairChoose');
  const point = await page.evaluate(() => {
    const h = __game.hint;
    if (h.wire.alert || h.problem) throw Error('Original wire marked as faulty');
    return __game.stage.project(h.wire.pointAt(h.u));
  });
  await page.touchscreen.tap(point.x, point.y);
  await page.waitForFunction(() => __game.world.wires.length === 1 && __game.hint?.type === 'connect');
  await heard('repairFix');
  const other = await page.evaluate(() => __game.stage.project(__game.world.wires[0].pointAt(0.5)));
  await page.touchscreen.tap(other.x, other.y);
  assert.equal(await page.evaluate(() => __game.world.wires.length), 1);
  await page.waitForFunction(() => __game.hint?.type === 'connect');
  const pair = await page.evaluate(() => [__game.hint.from, __game.hint.to].map(t => __game.stage.project(t.attachPoint())));
  const wrong = await page.evaluate(() => {
    const t = __game.world.parts[1].terminals.find(t => t !== __game.hint.to && t !== __game.hint.from);
    return __game.stage.project(t.attachPoint());
  });
  await drag(pair[0], wrong);
  await page.waitForFunction(() => __game.hint?.phrase === 'wrongWire');
  const mistake = await page.evaluate(() => __game.stage.project(__game.hint.wire.pointAt(__game.hint.u)));
  await page.touchscreen.tap(mistake.x, mistake.y);
  await page.waitForFunction(() => __game.hint?.type === 'connect');
  await drag(pair[1], pair[0]);
  await lit();
  await page.waitForFunction(() => document.querySelector('.mission h3').textContent.includes('восстановлена'));
  await tap('[data-study=back]');
  await lit();
  assert.deepEqual(await saved(), before);
  console.log('Repair passed and original preserved');

  await tap('.mach-btn');
  assert.equal(await page.locator('.mach-card').count(), 14);
  await tap('.try-light');
  await heard('studyPredict');
  async function flip() {
    const pt = await page.evaluate(() => {
      const p = __game.world.parts.find(p => p.kind === 'switch');
      return __game.stage.project(p.root.localToWorld(p.root.position.clone().set(0, 0.4, 0)));
    });
    await page.touchscreen.tap(pt.x, pt.y);
  }
  await wait(1600);
  await flip();
  await page.waitForFunction(() => __game.world.parts[3].closed && Math.abs(__game.world.parts[4].spin) > 0.4);
  await heard('studyStop');
  await tap('.mission .speak');
  assert.equal(await page.evaluate(() => window.takes.filter(k => k === 'studyStop').length), 2);
  await flip();
  await page.waitForFunction(() => !__game.world.parts[3].closed && Math.abs(__game.world.parts[4].spin) < 0.05);
  await tap('[data-study=bell]');
  await heard('studyBell');
  await wait(1600);
  await flip();
  await page.waitForFunction(() => __game.world.parts[4].ringing);
  await tap('[data-study=back]');
  await lit();
  assert.deepEqual(await saved(), before);
  console.log('Sensor, wheel inertia and bell passed');

  // Use a copy of a known circuit to check the explanation after motion starts.
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(800);
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('electro-table:inventions'));
    const parts = [['battery', 0, 3], ['bulb', -1.2, 0], ['lightSensor', 0.9, 0], ['ferris', 0, -3]]
      .map(([kind, x, z]) => ({ kind, x, z }));
    const wires = [[0,'a',1,'a'], [0,'b',1,'b'], [0,'a',2,'a'], [2,'b',3,'a'], [3,'b',0,'b']]
      .map(([i,k,j,l]) => ({ a: [i,k], b: [j,l] }));
    list.unshift({ ...list[0], id: 'test-replay', parts, wires });
    localStorage.setItem('electro-table:inventions', JSON.stringify(list));
  });
  const original = await saved();
  await tap('.inv-btn');
  await tap('.inv-replay');
  assert.equal(await page.evaluate(() => window.takes.includes('studyLight')), false);
  await heard('studyLight');
  assert.ok(await page.evaluate(() => Math.abs(__game.world.parts[3].spin) > 0.12 && document.documentElement.scrollWidth <= innerWidth));
  await tap('[data-study=back]');
  await lit();
  assert.deepEqual(await saved(), original);
  await page.setViewportSize({ width: 1024, height: 768 });
  await wait(800);
  for (const id of ['farm', 'city', 'factory', 'lab']) {
    await tap('[data-v=map]');
    await tap('[data-map=' + id + ']');
    await page.waitForFunction(id => __game.hud.level.id === id, id === 'lab' ? 'free' : id);
    await wait(1600);
  }
  await lit();
  assert.deepEqual(errors, []);
  console.log('Offline reload, maps and return passed');
  // Simulate partial eviction in this disposable browser context only.
  await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find(k => k.startsWith('electro-')));
    const clip = (await cache.keys()).find(req => req.url.endsWith('.mp3'));
    if (!clip || !await cache.delete(clip, { ignoreVary: true })) throw Error('No cached clip');
  });
  await tap('[data-v=map]');
  await page.waitForFunction(() => document.querySelector('.offline-status').textContent.includes('нужна сеть'));
  console.log('Missing file detected');
}

(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
