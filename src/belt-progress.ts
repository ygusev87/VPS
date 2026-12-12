/** A save stores only production data, never scene nodes or materials. */
export interface Workpiece {
  x: number;
  stage: number;
  tint?: string;
}

export interface BeltProgress {
  waiting: number;
  passed: number[];
  pieces: Workpiece[];
}

export function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function readBelt(saved: BeltProgress | undefined, start: number, stops: number[], done: boolean[], loaded: number) {
  const passed = stops.map((_, i) => Math.max(count(saved?.passed?.[i]), done[i + 1] ? 1 : 0, loaded));
  const pieces: Workpiece[] = [];
  if (Array.isArray(saved?.pieces)) {
    for (const part of saved.pieces.slice(0, 8)) {
      if (!part || !Number.isInteger(part.stage) || part.stage < 0 || part.stage >= stops.length) continue;
      const prev = part.stage ? stops[part.stage - 1] : start;
      if (!Number.isFinite(part.x) || part.x < prev - 0.02 || part.x > stops[part.stage] + 0.02) continue;
      pieces.push({ x: part.x, stage: part.stage, tint: part.tint });
    }
  }
  const waiting = count(saved?.waiting);
  // Layout 6 used to persist only task completion and lorry loads. Put one
  // unfinished item at the next station, without granting the next task.
  if (!pieces.length && !waiting && !loaded && done[0]) {
    let stage = 0;
    while (stage < stops.length - 1 && done[stage + 1]) stage++;
    pieces.push({ x: stops[stage], stage });
  }
  return { waiting, passed, pieces };
}
