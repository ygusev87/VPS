/** Both ways round work. Keep the oldest valid link when a post has two leads. */
export function motorPair<T>(from: [T, T], to: [T, T], wires: readonly { a: T; b: T | null; fixed: boolean }[]) {
  const routes = [to, [to[1], to[0]]];
  let route = -1;
  const used = [false, false];
  for (let i = 0; i < wires.length; i++) {
    const { a, b, fixed } = wires[i];
    if (fixed || b == null) continue;
    const input = from.includes(a) ? a : b;
    const output = input === a ? b : a;
    const j = from.indexOf(input);
    if (j < 0 && !to.includes(a) && !to.includes(b)) continue;
    const k = to.indexOf(output);
    if (j < 0 || k < 0 || used[j] || (route >= 0 && routes[route][j] !== output)) {
      return { remove: i, reversed: false, count: 0 };
    }
    route = j === k ? 0 : 1;
    used[j] = true;
  }
  const j = used.indexOf(false);
  return { remove: -1, reversed: route === 1, count: Number(used[0]) + Number(used[1]),
    missing: j < 0 ? undefined : { from: from[j], to: routes[Math.max(0, route)][j] } };
}

export function motorPosition(direction: -1 | 0 | 1, reversed: boolean) {
  return !reversed || !direction ? direction : direction === 1 ? -1 : 1;
}
