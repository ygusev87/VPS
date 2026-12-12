import { expect, it } from 'vitest';
import { readBelt } from './belt-progress';

const stations = [2, 12, 22, 32];

it('restores work in flight and retains the last completed operation without sharing save data', () => {
  const saved = {
    passed: [3, 1, 0, 0], waiting: 2,
    pieces: [{ x: 3, stage: 1, tint: '#5fc8ff' }, { x: 17, stage: 2, tint: '#ff5fa8' }],
  };
  const result = readBelt(saved, -2, stations, [true, true], 0);
  expect(result).toEqual(saved);
  result.pieces[0].x++;
  result.passed[0]++;
  expect(saved.pieces[0].x).toBe(3);
  expect(saved.passed[0]).toBe(3);
});

it('resumes legacy saves at the first unfinished operation without awarding a delivery', () => {
  for (let stage = 0; stage < stations.length; stage++) {
    const done = Array(stage + 1).fill(true);
    const belt = readBelt(undefined, -2, stations, done, 0);
    expect(belt.pieces).toEqual([{ stage, x: stations[stage] }]);
    expect(belt.passed[stage]).toBe(0);
  }
  expect(readBelt(undefined, -2, stations, [], 0).pieces).toEqual([]);
  expect(readBelt(undefined, -2, stations, [true], 1).pieces).toEqual([]);
});

it('drops impossible stages, bounds the queue on the belt and respects pending stock', () => {
  const invalid = [{ x: 9, stage: 0 }, { x: 9, stage: 4 }, { x: NaN, stage: 1 }, { x: 4, stage: 0.5 }];
  const queued = { waiting: 3, passed: [], pieces: invalid };
  expect(readBelt(queued, -2, stations, [true], 0).pieces).toEqual([]);
  expect(readBelt({ ...queued, pieces: Array(12).fill({ x: 1, stage: 0 }) }, -2, stations, [], 0).pieces).toHaveLength(8);
});
