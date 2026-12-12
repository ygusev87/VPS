// Local production preview only. Seed the last day station and crane from
// save data, attach crossed motor leads, then follow only the real tap halos.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const assert = require('node:assert/strict');
const url = new URL(process.env.URL || 'http://127.0.0.1:5403/');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
url.search = '?quickhints';

async function station(browser, width, height, crane) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const target = crane ? 8 : 6;
  const shot = tag => process.env.SHOTS && page.screenshot({ path: process.env.SHOTS + '/' + tag + width + '.jpg', quality: 95 });
  try {
    await page.goto(url.href);
    await page.waitForSelector('#loader.is-done', { state: 'attached', timeout: 60000 });
    await page.evaluate(() => __game.startMap('factory', true));
    await page.waitForTimeout(2200);
    await page.evaluate(({ crane, target }) => {
      const g = __game, m = g.map, p = m.progress();
      p.phase = crane ? 'evening' : 'day';
      p.done = p.done.map((_, i) => i < target - 1);
      if (crane) p.loaded = 3;
      else p.line = { waiting: 0, passed: [3, 3, 3, 0], pieces: [32.4, 31.1, 29.8].map(x => ({ x, stage: 3 })) };
      const n = m.needs[target - 1];
      const levers = [n, ...n.more].map(s => g.world.addPart('reverser', s.spot.x, s.spot.z));
      m.resume(p);
      levers.forEach((l, i) => {
        const motor = crane ? m.gantry : m.hoist, axis = crane ? String(i + 1) : '';
        g.connect(l.terminal('a'), motor.terminal('b' + axis));
        g.connect(motor.terminal('a' + axis), l.terminal('b'));
      });
    }, { crane, target });
    for (let i = 0; i < 9; i++) {
      await page.waitForFunction(t => __game.map.score[0] >= t ||
        (__game.stage.settled && __game.hint && Number(document.querySelector('.hints').style.opacity) > 0.9),
        target, { timeout: 17000 });
      if (await page.evaluate(t => __game.map.score[0] >= t, target)) break;
      const hint = await page.evaluate(() => {
        const g = __game, h = g.hint, r = document.querySelector('.halo.a').getBoundingClientRect();
        return { type: h?.type, phrase: h?.phrase, x: r.x + r.width/2, y: r.y + r.height/2, hooked:g.map.hooked };
      });
      console.log(width, crane ? 'crane' : 'hoist', i, JSON.stringify(hint));
      assert.equal(hint.type, 'tap');
      assert.equal(hint.phrase, 'tapReverser');
      assert.ok(hint.x > 12 && hint.x < width - 12 && hint.y > 12 && hint.y < height - 12);
      await shot((crane ? 'crane' : 'lift') + i + '-');
      await page.touchscreen.tap(hint.x, hint.y);
      await page.waitForTimeout(650);
      if (crane) {
        await page.waitForFunction(() => __game.stage.inView(__game.map.gantry.hookAt(), 14), null, { timeout: 1400 });
        await shot('hook' + i + '-');
      } else {
        await page.waitForFunction(() => __game.map.hoist.cabinFloor().y > 1.3, null, {timeout: 4500});
        assert.ok(await page.evaluate(() => {
          const m = __game.map, t = m.toys.find(t => t.transfer === 1);
          const floor = m.hoist.cabinFloor();
          return t && t.m.position.distanceTo(floor.setY(floor.y + 0.3)) < 0.15;
        }));
        await page.waitForFunction(() => __game.stage.inView(__game.map.hoist.cabinFloor(), 14), null, { timeout: 1400 });
        await shot('riding');
        await page.waitForFunction(() => __game.map.loaded === 3, null, { timeout: 23000 });
        await shot('three');
        break;
      }
    }
    assert.ok(await page.evaluate(t => __game.map.score[0] >= t, target));
    assert.deepEqual(errors, []);
    console.log(width, 'PASS', crane ? 'crossed crane pickup and delivery' : 'crossed lift and three boxes');
  } catch (e) {
    await shot('cross-failure');
    console.error(errors, await page.evaluate(() => {
      const g = __game, m = g.map;
      return [g.viewDebug, g.hint?.type, m?.score, m?.loaded, m?.toys?.map(t=>[t.stage,t.x,t.transfer]), m?.hoist?.end,
        m?.gantry?.trolleyX, m?.gantry?.hookY, m?.hooked, m?.focused?.ask];
    }));
    throw e;
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist','--mute-audio'] });
  try {
    for (const [w,h] of [[390,844],[1024,768]]) {
      if (process.env.W && +process.env.W !== w) continue;
      await station(browser, w, h, false);
      await station(browser, w, h, true);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
