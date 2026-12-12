import type { Invention } from './saves';
import type { Level } from './levels';
import type { World } from './world';
import type { Hint } from './hints';
import type { PhraseId } from './voice';
import type { Wire } from './wires';
import type { Part } from './parts/base';

export type Table = Pick<Invention, 'parts' | 'wires'>;
export type Supply = 'battery' | 'dynamo';

/** Same lamp and framing. The hand generator needs no switch. */
export function powerTable(source: Supply, portrait: boolean): Table {
  const lamp = { kind: 'bulb' as const, x: portrait ? 0 : 1.85, z: portrait ? -2.45 : -0.65 };
  const supply = { kind: source, x: portrait ? 0 : -1.85, z: portrait ? 2.25 : -0.65 };
  const parts: Table['parts'] = [supply, lamp];
  // Avoid crossing the switch with the live lead on narrow screens.
  const wires: Table['wires'] = [{ a: [0, 'a'], b: [1, portrait ? 'a' : 'b'] }];
  if (source === 'battery') {
    parts.push({ kind: 'switch', x: portrait ? -0.35 : 0, z: portrait ? -0.1 : 1.85 });
    if (portrait) wires[0].route = [[1.55, 1.9], [1.55, -1.9]];
    wires.push({ a: [1, portrait ? 'b' : 'a'], b: [2, 'a'] }, { a: [2, 'b'], b: [0, 'b'] });
  } else wires.push({ a: [1, portrait ? 'b' : 'a'], b: [0, 'b'] });
  return { parts, wires };
}

export class PowerStudy {
  readonly seen = new Set<Supply>();
  private litFor = 0;
  private winding = false;

  constructor(readonly source: Supply, previous?: PowerStudy) {
    if (previous) for (const kind of previous.seen) this.seen.add(kind);
  }

  get phrase(): PhraseId { return this.source === 'battery' ? 'tapSwitch' : 'crank'; }

  get title() {
    if (this.source === 'battery') return this.litFor ? 'Светит без рук!' : 'Нажми на выключатель';
    return this.litFor ? 'А если отпустить ручку?' : this.seen.has('dynamo') ? 'Без вращения свет гаснет' : 'Покрути красную ручку';
  }

  // Count the generator only after a visible glow and a real coast to rest.
  step(dt: number, lit: boolean, stopped: boolean) {
    this.litFor = lit ? this.litFor + dt : 0;
    if (this.seen.has(this.source)) return false;
    if (this.litFor >= 0.35) this.winding = true;
    if (!this.winding || (this.source === 'dynamo' && (lit || !stopped))) return false;
    this.seen.add(this.source);
    return true;
  }
}

export type Output = 'ferris' | 'bell';
type End = Table['wires'][number]['a'];

export const experiment: Level = {
  id: 'light-study', title: 'Свет и движение', task: 'Что включит свет?',
  icon: 'lightSensor', parts: [], tray: [], chain: [], fixed: true,
  intro: 'studyPredict', winPhrase: 'winChain', goal: () => false,
};

/** A separate branch powers the lamp. Only the sensor switches the second loop. */
export function lightTable(output: Output = 'ferris', portrait = false): Table {
  const at = (kind: Table['parts'][number]['kind'], x: number, z: number) => ({ kind, x, z });
  const join = (i: number, a: string, j: number, b: string) => ({ a: [i, a] as End, b: [j, b] as End });
  return {
    parts: portrait
      ? [at('battery', 0, 4.3), at('switch', -1.7, 1.8), at('bulb', -1.4, -0.55), at('lightSensor', 0.72, -0.55), at(output, 0.7, -3.1)]
      : [at('battery', -3.6, 1.7), at('switch', -3.7, -0.68), at('bulb', -1.15, -0.68), at('lightSensor', 0.87, -0.68), at(output, 3.7, -0.68)],
    wires: [
      join(0, 'a', 1, 'b'), join(1, 'a', 2, 'b'), join(2, 'a', 0, 'b'),
      join(0, 'a', 3, 'b'), join(3, 'a', 4, 'b'), join(4, 'a', 0, 'b'),
    ],
  };
}

/** Replaying a saved carousel uses the saved positions, endpoints and wire routes.
 * Open the lamp branch initially and close it at the start of the demonstration. */
export function replayable(table: Table) {
  const kinds = table.parts.map(p => p.kind);
  if (kinds.length !== 4 || table.wires.length !== 5 ||
      !['battery', 'bulb', 'lightSensor', 'ferris'].every(k => kinds.some(kind => kind === k))) return false;
  const [battery, bulb, sensor, wheel] = ['battery', 'bulb', 'lightSensor', 'ferris'].map(k => kinds.findIndex(kind => kind === k));
  // Each device must use both poles. The two direct lamp wires must go to opposite battery posts.
  const posts = (i: number, links = table.wires) =>
    links.flatMap(w => [w.a, w.b]).filter(([index]) => index === i).map(([, key]) => key).sort().join('');
  const lampBranch = table.wires.filter(w => w.a[0] === bulb || w.b[0] === bulb);
  if (posts(battery) !== 'aabb' || posts(battery, lampBranch) !== 'ab' ||
      [bulb, sensor, wheel].some(i => posts(i) !== 'ab')) return false;
  const links = table.wires.map(w => [kinds[w.a[0]], kinds[w.b[0]]].sort().join('-'));
  return ['battery-bulb', 'battery-bulb', 'battery-lightSensor', 'ferris-lightSensor', 'battery-ferris'].every(link => {
    const i = links.indexOf(link);
    if (i < 0) return false;
    links.splice(i, 1);
    return true;
  });
}

export function sameLinks(a: Table, b: Table) {
  const key = (w: Table['wires'][number]) => [JSON.stringify(w.a), JSON.stringify(w.b)].sort().join('/');
  const actual = new Set(a.wires.map(key));
  return actual.size === b.wires.length && b.wires.every(w => actual.has(key(w)));
}

export function originalLink(world: World, original: Table, wire: Wire) {
  return original.wires.some(({ a, b }) => {
    const from = world.parts[a[0]]?.terminal(a[1]), to = world.parts[b[0]]?.terminal(b[1]);
    return from && to && wire.touches(from) && wire.touches(to);
  });
}

export function repairHint(world: World, original: Table): Hint | null {
  const port = ([i, key]: End) => world.parts[i]?.terminal(key);
  const matching = (a: End, b: End) => world.wires.find(w => w.touches(port(a)) && w.touches(port(b)));
  const wrong = world.wires.find(w => !originalLink(world, original, w));
  if (wrong) return { type: 'tapWire', wire: wrong, at: null, u: 0.5, problem: 'wrong', phrase: 'wrongWire' };
  const missing = original.wires.find(link => !matching(link.a, link.b));
  if (!missing) return null;
  const from = port(missing.a), to = port(missing.b);
  return from && to ? { type: 'connect', from, to, phrase: 'connect' } : null;
}

// Stay close enough to light the sensor, while leaving room for the other
// devices. Prefer a visible spot and a short, straight drag.
export function sensorTarget(world: World, lamp: Part, sensor: Part) {
  const center = lamp.root.position;
  const start = sensor.root.position;
  const angle = Math.atan2(start.z - center.z, start.x - center.x);
  let best = -Infinity;
  const target = center.clone();
  for (let i = 0; i < 24; i++) {
    const a = angle + i * Math.PI / 12;
    const point = center.clone().set(center.x + 2.1 * Math.cos(a), 0, center.z + 2.1 * Math.sin(a));
    let room = 0.3;
    for (const p of world.parts) {
      if (p === sensor || p === lamp) continue;
      room = Math.min(room, point.distanceTo(p.root.position) - sensor.radius - p.radius);
    }
    const score = room * 10 - point.distanceTo(start) - (world.stage.inView(point, 42) ? 0 : 8);
    if (score > best) {
      best = score;
      target.copy(point);
    }
  }
  return target;
}

/** The question follows what the child can see. A closed switch alone
 * doesn't prove the sensor is in range or that the wheel is turning. */
export class LightStudy {
  private stable = 0;
  private asked = false;
  private missing = 0;
  private running = false;
  used = false;

  constructor(readonly output: Output | 'replay') {}

  get phrase(): PhraseId {
    if (this.output === 'replay') return this.running ? 'studyLight' : 'lightTip';
    if (this.needsLight) return 'lightTip';
    if (this.output === 'bell') return this.running ? 'bell' : 'studyBell';
    return this.running ? 'studyStop' : this.used ? 'tapSwitch' : 'studyPredict';
  }

  repeat() {
    if (this.running) this.asked = true;
    return this.phrase;
  }

  get needsLight() {
    return this.missing >= 0.8;
  }

  get title() {
    if (this.needsLight) return 'Подвинь датчик к лампе';
    if (this.output === 'replay') return 'Как свет включает колесо';
    if (this.output === 'bell') return this.running ? 'Звонок звенит!' : 'Как позвонить светом?';
    return this.running ? 'Что будет, если выключить свет?' : this.used ? 'Как снова запустить колесо?' : 'Что включит свет?';
  }

  step(dt: number, lit: boolean, active: boolean, quiet: boolean): PhraseId | null {
    this.running = lit && active;
    this.stable = this.running ? this.stable + dt : 0;
    this.missing = lit && !active ? this.missing + dt : 0;
    if (this.asked || !quiet || this.stable < 0.7 || this.output === 'bell') return null;
    this.asked = true;
    return this.phrase;
  }
}
