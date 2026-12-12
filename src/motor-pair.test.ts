import { expect, it } from 'vitest';
import { motorPair, motorPosition } from './motor-pair';

const wire = (a: string, b: string) => ({ a, b, fixed: false });
const inspect = (...wires: ReturnType<typeof wire>[]) => motorPair(['a', 'b'], ['x', 'y'], wires);

for (const reverse of [true, false]) {
  for (const secondFirst of [true, false]) {
    it(`completes a motor loop (crossed=${reverse}, second first=${secondFirst}) without undoing it`, () => {
      const a = wire('a', reverse ? 'y' : 'x');
      const b = wire('b', reverse ? 'x' : 'y');
      const [first, last] = secondFirst ? [b, a] : [a, b];
      const partial = inspect(wire(first.b, first.a));
      expect(partial.missing).toEqual({ from: last.a, to: last.b });
      const full = inspect(first, last);
      expect(full).toMatchObject({ count: 2, remove: -1, reversed: reverse });
      expect(full.missing).toBeUndefined();
      expect(motorPosition(1, full.reversed)).toBe(reverse ? -1 : 1);
      expect(motorPosition(-1, full.reversed)).toBe(reverse ? 1 : -1);
      expect(motorPosition(0, full.reversed)).toBe(0);
    });
  }
}

it('keeps both crossed leads and flags a third or a connection to another axis', () => {
  const links = [wire('y', 'a'), wire('b', 'x')];
  expect(inspect(...links, wire('x', 'a')).remove).toBe(2);
  expect(inspect(...links, wire('b', 'j')).remove).toBe(2);
  expect(inspect(...links, wire('j', 'k')).count).toBe(2);
  expect(inspect(wire('a', 'x'), wire('b', 'x')).remove).toBe(1);
  expect(inspect(wire('a', 'b')).remove).toBe(0);
  expect(inspect().missing).toEqual({ from: 'a', to: 'x' });
});
