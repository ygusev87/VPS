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
  await wait(1500);
  const point = await page.evaluate(() => __game.stage.project(__game.world.wires[0].pointAt(0.5)));
  await page.touchscreen.tap(point.x, point.y);
  await page.waitForFunction(() => __game.world.wires.length === 1 && __game.hint?.type === 'connect');
  const pair = await page.evaluate(() => [__game.hint.from, __game.hint.to].map(t => __game.stage.project(t.attachPoint())));
  await drag(...pair);
  await lit();
  await page.waitForFunction(() => document.querySelector('.mission h3').textContent.includes('восстановлена'));
  await tap('[data-study=back]');
  await lit();
  assert.deepEqual(await saved(), before);
  console.log('Repair passed and original preserved');

  await tap('.mach-btn');
  assert.equal(await page.locator('.mach-card').count(), 14);
  await tap('.try-light');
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
  await flip();
  await page.waitForFunction(() => !__game.world.parts[3].closed && Math.abs(__game.world.parts[4].spin) < 0.05);
  await tap('[data-study=bell]');
  await wait(1600);
  await flip();
  await page.waitForFunction(() => __game.world.parts[4].ringing);
  await tap('[data-study=back]');
  await lit();
  assert.deepEqual(await saved(), before);
  console.log('Sensor, wheel inertia and bell passed');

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
