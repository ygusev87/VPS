import { it, expect } from 'vitest';
import { solveCircuit, type CircuitElement } from './circuit/solver';
import { lightTable, replayable, sameLinks, type Table } from './experiment';

for (const output of ['bell', 'ferris'] as const) {
  it(`powers the ${output} from the sensor loop independently of the lamp`, () => {
    const run = (lamp: boolean, sensor: boolean) => {
      const parts: CircuitElement[] = [
        { kind: 'battery', id: 'pack', a: '0a', b: '0b' },
        { kind: 'switch', id: 'switch', a: '1a', b: '1b', closed: lamp },
        { kind: 'bulb', id: 'light', a: '2a', b: '2b' },
        { kind: 'switch', id: 'sensor', a: '3a', b: '3b', closed: sensor },
        { kind: output === 'bell' ? 'bulb' : 'motor', id: 'out', r: output === 'bell' ? 15 : 8, a: '4a', b: '4b' },
      ];
      for (const w of lightTable(output).wires) parts.push({ kind: 'wire', id: 'w' + parts.length, a: w.a.join(''), b: w.b.join('') });
      const result = solveCircuit(parts);
      expect(result.shorted.size).toBe(0);
      return ['light', 'out'].map(id => Math.abs(result.elements.get(id)!.level) > 0.2);
    };
    expect(run(false, false)).toEqual([false, false]);
    expect(run(true, false)).toEqual([true, false]);
    expect(run(true, true)).toEqual([true, true]);
    expect(run(false, true)).toEqual([false, true]);
  });
}

it('accepts repair from either end in any order but checks exact contacts', () => {
  const a = lightTable();
  const copy = { ...a, wires: a.wires.map(({ a, b }) => ({ a: b, b: a })).reverse() };
  expect(sameLinks(copy, a)).toBe(true);
  expect(sameLinks({ ...copy, wires: copy.wires.slice(1) }, a)).toBe(false);
  copy.wires[0] = copy.wires[1];
  expect(sameLinks(copy, a)).toBe(false);
});

it('offers the replay only for the matching four-part circuit', () => {
  const a: Table = {
    parts: lightTable().parts.filter(p => p.kind !== 'switch'),
    wires: [
      { a: [0, 'a'], b: [1, 'a'] }, { a: [0, 'b'], b: [1, 'b'] },
      { a: [0, 'a'], b: [2, 'a'] }, { a: [2, 'b'], b: [3, 'a'] }, { a: [3, 'b'], b: [0, 'b'] },
    ],
  };
  expect(replayable(a)).toBe(true);
  a.wires[0].a = [0, 'b'];
  expect(replayable(a)).toBe(false);
  expect(replayable(lightTable('bell'))).toBe(false);
});
