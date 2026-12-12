import type { Invention } from './saves';
import type { Level } from './levels';
import type { World } from './world';
import type { Hint } from './hints';

export type Table = Pick<Invention, 'parts' | 'wires'>;
export type Output = 'ferris' | 'bell';
type End = Table['wires'][number]['a'];

export const experiment: Level = {
  id: 'light-study', title: 'Свет и движение', task: 'Что включит свет?',
  icon: 'lightSensor', parts: [], tray: [], chain: [], fixed: true,
  intro: 'tapSwitch', winPhrase: 'winChain', goal: () => false,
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

export function repairHint(world: World, original: Table): Hint | null {
  const port = ([i, key]: End) => world.parts[i]?.terminal(key);
  const matching = (a: End, b: End) => world.wires.find(w => w.touches(port(a)) && w.touches(port(b)));
  const wrong = world.wires.find(w => !original.wires.some(link => matching(link.a, link.b) === w));
  if (wrong) return { type: 'tapWire', wire: wrong, at: null, u: 0.5, problem: 'wrong', phrase: 'wrongWire' };
  const missing = original.wires.find(link => !matching(link.a, link.b));
  if (!missing) return null;
  const from = port(missing.a), to = port(missing.b);
  return from && to ? { type: 'connect', from, to, phrase: 'connect' } : null;
}
