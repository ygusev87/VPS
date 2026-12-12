// Two buttons under the progress card: the sticker album and "My inventions"
// (saved tables). Both open a sheet over the game like the map picker.
import type { Album, Sticker } from './album';
import type { Level } from './levels';
import type { Invention } from './saves';
import { ALL_ITEMS, GROUPS, itemKey } from './parts/catalog';
import { replayable } from './experiment';
import { chooseBear, postcard, type Paint } from './delivery';
import { clueFor } from './sticker-clues';
import type { PhraseId } from './voice';
import { thumb } from './thumbs';

export interface ShelfHooks {
  onSticker(phrase: PhraseId): void;
  onFind(s: Sticker): void;
  onAlbum(): void;
  shop(): Paint | null | undefined;
  onTrip(paint: Paint): void;
  onInventions(empty: boolean): void;
  /** Save a separate copy. Report storage errors separately from an empty table. */
  onSave(): 'saved' | 'empty' | 'full';
  onFavorite(id: string): boolean;
  onLoad(inv: Invention): void;
  onStudy(kind: 'power' | 'try' | 'repair' | 'replay', inv?: Invention): void;
  onDelete(inv: Invention, sure: boolean): void;
  inventions(): Invention[];
  onMachines(): void;
  onMachine(m: Level): void;
  /** The ready-made machines, which are done, and their pictures once got working. */
  machines(): { level: Level; done: boolean; pic?: string }[];
}

const STICKER_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14v9.5l-5.5 5.5H5z"/><path d="M13.5 19.5V14H19" class="fill"/><path d="m12 7.4 1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z" class="fill"/></svg>';
const FOLDER_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v9.3a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M12 10.2v5.6M9.2 13h5.6"/></svg>';
const GEAR_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l1.3 2.2 2.5-.5.6 2.5 2.4.9-.8 2.4 1.7 1.9-1.9 1.7.8 2.4-2.4.9-.6 2.5-2.5-.5L12 20.5l-1.3-2.2-2.5.5-.6-2.5-2.4-.9.8-2.4L4.3 12l1.9-1.7-.8-2.4 2.4-.9.6-2.5 2.5.5z"/><circle cx="12" cy="12" r="3" class="fill"/></svg>';
const PLUS = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const CROSS = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>';

export class Shelf {
  private bar: HTMLElement;
  private albumBtn: HTMLButtonElement;
  private albumSheet: HTMLElement;
  private invSheet: HTMLElement;
  private machSheet: HTMLElement;
  private armed: string | null = null;

  constructor(
    private album: Album,
    private hooks: ShelfHooks,
    root = document.getElementById('hud')!,
  ) {
    this.machineNames = new Map(this.hooks.machines().map(m => [m.level.id, m.level.title]));
    this.bar = document.createElement('div');
    this.bar.className = 'shelf';
    this.bar.innerHTML = `
      <button class="shelf-btn album-btn" aria-label="Мои наклейки">${STICKER_ICON}<span class="shelf-count"></span></button>
      <button class="shelf-btn inv-btn" aria-label="Мои изобретения">${FOLDER_ICON}</button>
      <button class="shelf-btn mach-btn" aria-label="Мастерская">${GEAR_ICON}</button>`;
    // Before the level drop-down, so the open list covers the buttons.
    root.insertBefore(this.bar, root.querySelector('.lessons'));
    this.albumBtn = this.bar.querySelector('.album-btn')!;

    this.albumSheet = sheet('album-sheet', 'Мои наклейки');
    this.invSheet = sheet('inv-sheet', 'Мои изобретения');
    this.machSheet = sheet('mach-sheet', 'Мастерская');
    root.append(this.albumSheet, this.invSheet, this.machSheet);
    this.bar.querySelector('.mach-btn')!.addEventListener('click', () => {
      this.renderMachines();
      this.machSheet.hidden = false;
      this.hooks.onMachines();
    });
    this.machSheet.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === this.machSheet || t.closest('.sheet-close')) {
        this.machSheet.hidden = true;
        return;
      }
      if (t.closest('.try-power')) {
        this.machSheet.hidden = true;
        this.hooks.onStudy('power');
        return;
      }
      if (t.closest('.try-light')) {
        this.machSheet.hidden = true;
        this.hooks.onStudy('try');
        return;
      }
      const card = t.closest<HTMLElement>('.mach-card');
      const m = card && this.hooks.machines().find((x) => x.level.id === card.dataset.id);
      if (!m) return;
      this.machSheet.hidden = true;
      this.hooks.onMachine(m.level);
    });

    this.albumBtn.addEventListener('click', () => {
      this.renderAlbum();
      this.albumSheet.hidden = false;
      this.hooks.onAlbum();
    });
    this.bar.querySelector('.inv-btn')!.addEventListener('click', () => {
      this.armed = null;
      this.renderInventions();
      this.invSheet.hidden = false;
      this.hooks.onInventions(this.hooks.inventions().length === 0);
    });
    for (const s of [this.albumSheet, this.invSheet]) {
      s.addEventListener('click', (e) => {
        if (e.target === s || (e.target as HTMLElement).closest('.sheet-close')) s.hidden = true;
      });
    }
    this.albumSheet.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('.album-tab');
      if (tab) {
        this.page = tab.dataset.page!;
        this.renderAlbum();
        return;
      }
      const el = (e.target as HTMLElement).closest<HTMLElement>('.sticker');
      if (!el) return;
      const s = this.album.stickers.find((x) => x.id === el.dataset.id);
      if (!s) return;
      el.classList.remove('is-wiggle');
      void el.offsetWidth;
      el.classList.add('is-wiggle');
      const got = this.album.has(s.id);
      const title = this.label(s);
      const tip = this.albumSheet.querySelector<HTMLElement>('.sticker-tip')!;
      this.albumSheet.querySelector('.is-selected')?.classList.remove('is-selected');
      el.classList.add('is-selected');
      if (got) {
        tip.textContent = `★ ${title}`;
        this.hooks.onSticker(s.say);
        return;
      }
      const machine = this.page === 'machine' ? this.hooks.machines().find(m => m.level.id === s.id.slice(8))?.level : null;
      const item = ALL_ITEMS.find(it => itemKey(it) === s.id);
      const [picture, phrase, action] = clueFor(s.id, item?.kind);
      const source = item ? itemKey(item) : machine?.icon;
      const pic = source ? `<img alt="" src="${thumb(source, true)}">` : stickerFace(this.album, s);
      const helper = machine ? '' : `<img alt="" src="${thumb(picture, true)}">`;
      tip.innerHTML = `<button class="sticker-go">${pic}${helper}<span>${machine?.task ?? action}</span><b>▶</b></button>`;
      tip.querySelector('button')!.onclick = () => {
        this.albumSheet.hidden = true;
        if (machine) this.hooks.onMachine(machine);
        else this.hooks.onFind(s);
      };
      this.hooks.onSticker(machine?.intro ?? phrase);
    });
    this.invSheet.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.inv-new')) {
        const status = this.hooks.onSave();
        this.armed = null;
        this.renderInventions();
        this.invSheet.querySelector('.inv-notice')!.textContent = status === 'saved' ? '✓ Сохранено'
          : status === 'empty' ? 'Добавь детали на стол' : 'Не удалось сохранить. Проверь место на устройстве.';
        return;
      }
      const card = t.closest<HTMLElement>('.inv-card');
      if (!card) return;
      const inv = this.hooks.inventions().find((i) => i.id === card.dataset.id);
      if (!inv) return;
      if (t.closest('.inv-star')) {
        this.armed = null;
        const ok = this.hooks.onFavorite(inv.id);
        this.renderInventions();
        if (!ok) this.invSheet.querySelector('.inv-notice')!.textContent = 'Не удалось сохранить изменения';
        return;
      }
      if (t.closest('.inv-del')) {
        const sure = this.armed === inv.id;
        this.armed = sure ? null : inv.id;
        this.hooks.onDelete(inv, sure);
        this.renderInventions();
        return;
      }
      this.invSheet.hidden = true;
      if (t.closest('.inv-repair')) this.hooks.onStudy('repair', inv);
      else if (t.closest('.inv-replay')) this.hooks.onStudy('replay', inv);
      else this.hooks.onLoad(inv);
    });
    this.updateCount();
  }

  updateCount() {
    this.bar.querySelector('.shelf-count')!.textContent = this.album.count ? `${this.album.count}` : '';
  }

  /** A new sticker flies from where it was earned into the album button. */
  fly(s: Sticker, from: { x: number; y: number }) {
    const el = document.createElement('div');
    el.className = 'sticker-fly';
    el.innerHTML = stickerFace(this.album, s);
    document.body.append(el);
    const to = this.albumBtn.getBoundingClientRect();
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;
    el.style.left = `${from.x}px`;
    const top = Math.max(44, from.y - 64);
    el.style.top = `${top}px`;
    const anim = el.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.2) rotate(-30deg)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(0.84) rotate(8deg)', opacity: 1, offset: 0.25 },
        { transform: 'translate(-50%, -50%) scale(0.7) rotate(0deg)', opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${tx - from.x}px), calc(-50% + ${ty - top}px)) scale(0.35)`, opacity: 0.9 },
      ],
      { duration: 1300, easing: 'cubic-bezier(0.45, 0, 0.3, 1)' },
    );
    anim.onfinish = () => {
      el.remove();
      this.updateCount();
      this.albumBtn.classList.remove('is-bump');
      void this.albumBtn.offsetWidth;
      this.albumBtn.classList.add('is-bump');
    };
  }

  private page = 'lab';

  private renderAlbum() {
    const a = this.album;
    const pages = [
      ['lab', 'Лаборатория', 'bulb:warm'],
      ['machine', 'Машины', 'helicopter'],
      ['farm', 'Ферма', 'farm:cow'],
      ['city', 'Город', 'city:tram'],
      ['factory', 'Завод', 'factory:lathe'],
    ];
    const tabOf = (id: string) => pages.find(([key]) => id.startsWith(key + ':'))?.[0] ?? 'lab';
    const within = (id: string) => a.stickers.filter(s => tabOf(s.id) === id);
    const counts = (items: Sticker[]) => `${items.filter(s => a.has(s.id)).length} / ${items.length}`;
    const tabs = pages.map(([id, title, icon]) => {
      const cover = a.stickers.find(s => s.id === icon)!;
      return `<button class="album-tab" data-page="${id}" aria-label="${title}" aria-pressed="${this.page === id}">
        ${stickerFace(a, cover)}<small>${counts(within(id))}</small></button>`;
    }).join('');
    const group = (title: string, items: Sticker[]) => {
      const sorted = [...items].sort((x, y) => Number(a.has(y.id)) - Number(a.has(x.id)));
      return `<h3>${title} <small>${counts(items)}</small></h3><div class="sticker-grid">${sorted.map(s => {
        const label = this.label(s);
        return `<button class="sticker${a.has(s.id) ? ' is-got' : ''}" aria-label="${label}" data-id="${s.id}">${stickerFace(a, s)}</button>`;
      }).join('')}</div>`;
    };
    const body = this.page === 'lab' ? GROUPS.map(g => {
      const ids = new Set(g.items.map(itemKey));
      if (g.id === 'chain') ids.add('chain');
      return group(g.name, a.stickers.filter(s => ids.has(s.id)));
    }).join('') : group(pages.find(([key]) => this.page === key)![1], within(this.page));
    this.albumSheet.querySelector('h2')!.innerHTML = `Мои наклейки <span class="sheet-sub">${a.count} из ${a.total}</span>`;
    this.albumSheet.querySelector('.sheet-body')!.innerHTML = `<div class="album-cover"><div class="album-tabs">${tabs}</div>
      <div class="sticker-tip" aria-live="polite"></div></div>${body}`;
    const bodyEl = this.albumSheet.querySelector('.sheet-body')!;
    const shop = this.hooks.shop();
    const send = (paint: Paint) => {
      this.albumSheet.hidden = true;
      this.hooks.onTrip(paint);
    };
    if (shop !== null) {
      const cover = bodyEl.querySelector('.album-cover')!;
      if (this.page === 'factory' || !shop) cover.after(chooseBear(send));
      if (shop) {
        cover.insertAdjacentHTML('afterend', postcard(shop));
        bodyEl.querySelector('.postcard')!.addEventListener('click', () => send(shop));
      }
    }
    bodyEl.scrollTop = 0;
  }

  private label(s: Sticker) {
    if (s.id === 'chain') return 'Цепная реакция';
    if (s.id.startsWith('machine:')) return this.machineNames.get(s.id.slice(8)) ?? 'Машина';
    return ALL_ITEMS.find(it => itemKey(it) === s.id)?.name ?? s.emoji ?? '';
  }

  private machineNames = new Map<string, string>();

  /** A preview of three parts until the machine earns its own photo. */
  private renderMachines() {
    const list = this.hooks.machines();
    const n = list.filter((m) => m.done).length;
    this.machSheet.querySelector('h2')!.innerHTML = `Мастерская <span class="sheet-sub">${n} из ${list.length}</span>`;
    this.machSheet.querySelector('.sheet-body')!.innerHTML = `<button class="try-light">
      <img alt="" src="${thumb('bulb:warm', true)}"/><span>→</span>
      <img alt="" src="${thumb('lightSensor', true)}"/><span>→</span>
      <img alt="" src="${thumb('ferris', true)}"/>
      <strong>Опыт со светом</strong><span>▶</span>
    </button><button class="try-power">
      <img alt="" src="${thumb('battery', true)}"><span>→</span>
      <img alt="" src="${thumb('bulb:warm', true)}"><span>←</span>
      <img alt="" src="${thumb('dynamo', true)}">
      <strong>Одна лампа, два способа</strong><span>▶</span>
    </button><div class="inv-grid">${list
      .map(
        (m, i) => `<button class="mach-card${m.done ? ' is-done' : ''}" data-id="${m.level.id}" aria-label="${m.level.title}">
          ${m.pic ? '<img class="mach-photo" alt=""/>' : machinePreview(m.level)}
          <span class="mach-title">${m.level.title}</span>
          <span class="mach-num">${i + 1}</span>
          ${m.done ? '<span class="mach-star">★</span>' : ''}
        </button>`,
      )
      .join('')}</div>`;
    this.machSheet.querySelectorAll<HTMLImageElement>('.mach-photo').forEach(img => {
      img.src = list.find(m => m.level.id === img.closest<HTMLElement>('.mach-card')!.dataset.id)!.pic!;
    });
  }

  private renderInventions() {
    const list = this.hooks.inventions();
    const grid = (items: Invention[], save = false) => `<div class="inv-grid">
      ${save ? `<button class="inv-new" aria-label="Сохранить">${PLUS}</button>` : ''}
      ${items.map(i => `<div class="inv-card${this.armed === i.id ? ' is-armed' : ''}" data-id="${i.id}">
        <button class="inv-open" aria-label="Открыть копию"><img alt=""/></button>
        <button class="inv-star" aria-pressed="${!!i.favorite}" aria-label="В избранное">${i.favorite ? '★' : '☆'}</button>
        <button class="inv-del" aria-label="Выбросить">${CROSS}</button>
        ${i.wires.length ? '<button class="inv-repair" aria-label="Почини мою схему">🛠️</button>' : ''}
        ${replayable(i) ? '<button class="inv-replay" aria-label="Как это работает">▶</button>' : ''}
      </div>`).join('')}
    </div>`;
    const personal = list.filter(i => !i.machine).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
    const auto = list.filter(i => i.machine);
    const body = this.invSheet.querySelector<HTMLElement>('.sheet-body')!;
    body.innerHTML = `<div role="status" class="inv-notice"></div>${grid(personal, true)}
      ${auto.length ? `<h3>Собранные машины</h3>${grid(auto)}` : ''}`;
    body.querySelectorAll<HTMLImageElement>('.inv-card img').forEach((img, i) => {
      img.src = i < personal.length ? personal[i].pic : auto[i - personal.length].pic;
    });
  }
}

/** Use the real miniature parts. Put the distinctive part in front and two companions behind it. */
function machinePreview(level: Level) {
  const others = [...new Set(level.parts.map(p => p.kind))].filter(k => k !== level.icon);
  const parts = others.filter(k => k !== 'battery' && k !== 'bigBattery');
  const sides = parts.length >= 2 ? parts : others;
  return `<span class="mach-model">
    <img alt="" src="${thumb(sides[0], true)}"/>
    <img alt="" src="${thumb(sides[sides.length - 1], true)}"/>
    <img alt="" src="${thumb(level.icon, true)}"/>
  </span>`;
}

function sheet(cls: string, title: string) {
  const s = document.createElement('section');
  s.className = `maps sheet ${cls}`;
  s.hidden = true;
  s.setAttribute('aria-label', title);
  s.innerHTML = `<div class="maps-card"><button class="sheet-close" aria-label="Закрыть">${CROSS}</button><h2>${title}</h2><div class="sheet-body"></div></div>`;
  return s;
}

function stickerFace(a: Album, s: Sticker) {
  const pic = a.picture(s);
  return pic ? `<img alt="" src="${pic}"/>` : `<span class="sticker-emoji">${s.emoji}</span>`;
}
