import type { Invention } from './saves';

const KEY = 'electro-table:inventions';
/** Pictures are small JPEGs; a dozen tables fit easily in local storage. */
const MAX = 12;

export function loadInventions(): Invention[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Invention[]) : [];
  } catch {
    return [];
  }
}

function store(list: Invention[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** One rolling auto-save per project. Never silently evict a child's own work. */
export function saveInvention(inv: Invention): boolean {
  const old = loadInventions();
  const personal = old.filter(i => !i.machine || i.favorite);
  const auto = old.filter(i => i.machine && !i.favorite && i.machine !== inv.machine);
  if (inv.machine) auto.unshift(inv);
  else personal.unshift(inv);
  auto.length = Math.min(MAX, auto.length);
  // setItem is atomic. If even the new item won't fit, leave the old record intact.
  for (;;) {
    if (store([...personal, ...auto])) return true;
    if (auto.length <= (inv.machine ? 1 : 0)) return false;
    auto.pop();
  }
}

export function toggleFavorite(id: string) {
  const list = loadInventions();
  const inv = list.find(i => i.id === id);
  if (!inv) return false;
  inv.favorite = !inv.favorite;
  // A starred copy becomes the child's own. Winning the same machine cannot replace it.
  delete inv.machine;
  return store(list);
}

export function deleteInvention(id: string) {
  store(loadInventions().filter((i) => i.id !== id));
}
