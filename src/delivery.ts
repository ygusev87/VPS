// The paint recipes tint the same warm wood on the belt and in the shop.
export const paints = [
  { id: 'rose', name: 'Красный', tint: '#ff5fa8' },
  { id: 'sky', name: 'Бирюзовый', tint: '#5fc8ff' },
  { id: 'honey', name: 'Медовый', tint: '#ffd23f' },
  { id: 'mint', name: 'Салатовый', tint: '#7dff6b' },
] as const;
export type Paint = typeof paints[number];

const key = 'electro-table:shop';
export class Delivery {
  private choice?: Paint;
  constructor() {
    try {
      const id = localStorage.getItem(key);
      this.choice = paints.find(p => p.id === id);
    } catch { /* This session can still keep its toy. */ }
  }

  get bear() { return this.choice; }

  // One display case. A replay or a different colour never adds a duplicate.
  deliver(paint: Paint) {
    this.choice = paint;
    try { localStorage.setItem(key, paint.id); } catch { /* Storage blocked or full. */ }
  }
}

const path = import.meta.env.BASE_URL + 'maps/';
export function portrait(paint?: Paint) {
  return path + 'delivery/' + (paint?.id ?? 'van') + '.webp';
}

export function chooseBear(send: (paint: Paint) => void) {
  const node = document.createElement('section');
  node.className = 'bear-choice';
  node.innerHTML = '<h3>Кого отправим в город?</h3>';
  for (const paint of paints) {
    const button = document.createElement('button');
    button.dataset.paint = paint.id;
    button.setAttribute('aria-label', paint.name + ' мишка');
    button.innerHTML = '<img alt="" src="' + portrait(paint) + '"><span>' + paint.name + '</span>';
    button.onclick = () => send(paint);
    node.append(button);
  }
  return node;
}

export function postcard(paint: Paint) {
  return '<button class="postcard" aria-label="Повторить поездку мишки в город">' +
    '<img class="post-town" alt="" src="' + path + 'city.webp">' +
    '<img class="post-toy" alt="" src="' + portrait(paint) + '">' +
    '<span>Привет из города!<small>Завод → Магазин игрушек</small></span>' +
    '<img class="post-van" alt="" src="' + portrait() + '"><b>▶</b></button>';
}
