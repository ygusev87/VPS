import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Invention } from './saves';
import { loadInventions, saveInvention, toggleFavorite } from './inventions';

const entry = (id: string, machine?: string): Invention => ({
  id, machine, pic: '', at: 1, parts: [], wires: [],
});

let quota: number;
beforeEach(() => {
  let raw = '[]';
  quota = Infinity;
  vi.stubGlobal('localStorage', {
    getItem: () => raw,
    setItem: (_: string, data: string) => {
      if (JSON.parse(data).length > quota) throw new Error('quota');
      raw = data;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('retains personal work and starred copies across repeated machine wins', () => {
  saveInvention(entry('old'));
  saveInvention(entry('first', 'm-party'));
  toggleFavorite('first');
  for (let i = 0; i < 20; i++) saveInvention(entry('auto' + i, 'm-' + i));
  saveInvention(entry('second', 'm-party'));
  saveInvention(entry('third', 'm-party'));
  const list = loadInventions();
  expect(list.filter(i => i.machine)).toHaveLength(12);
  expect(list.filter(i => i.machine === 'm-party').map(i => i.id)).toEqual(['third']);
  expect(list.find(i => i.id === 'first')).toMatchObject({ favorite: true });
  expect(list.some(i => i.id === 'old')).toBe(true);
});

it('evicts only automatic copies under quota pressure and fails atomically', () => {
  quota = 2;
  saveInvention(entry('a'));
  saveInvention(entry('auto', 'm-party'));
  expect(saveInvention(entry('b'))).toBe(true);
  expect(saveInvention(entry('c'))).toBe(false);
  expect(saveInvention(entry('again', 'm-party'))).toBe(false);
  expect(loadInventions().map(i => i.id)).toEqual(['b', 'a']);
});
