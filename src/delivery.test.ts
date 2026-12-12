import { afterEach, expect, it, vi } from 'vitest';
import { Delivery, paints } from './delivery';

afterEach(() => vi.unstubAllGlobals());

it('keeps one shop window across visits and colour changes, apart from city progress', () => {
  const data = new Map([['electro-table:city', 'unfinished']]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k), setItem: (k: string, v: string) => data.set(k, v) });
  const order = new Delivery();
  expect(order.bear).toBeUndefined();
  for (const paint of [...paints, paints[0]]) {
    order.deliver(paint);
    expect(new Delivery().bear).toBe(paint);
    expect(data.size).toBe(2);
  }
  expect(data.get('electro-table:city')).toBe('unfinished');
});

it('ignores unknown colours and holds the chosen bear when storage is unavailable', () => {
  vi.stubGlobal('localStorage', { getItem: () => '__proto__' });
  expect(new Delivery().bear).toBeUndefined();
  vi.stubGlobal('localStorage', { getItem: () => { throw Error(); }, setItem: () => { throw Error(); } });
  const order = new Delivery();
  order.deliver(paints[1]);
  expect(order.bear).toBe(paints[1]);
});
