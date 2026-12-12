// Touch handling:
//  • press a terminal and drag → stretch a wire to another terminal
//  • press a part and drag → move it (drop on the parts panel to put it away)
//  • tap a part → switches toggle, everything else wiggles
//  • tap a wire → it comes off
//  • drag empty table → pan; two fingers → pinch-zoom; mouse wheel → zoom
import * as THREE from 'three';
import { fits, type LightColor, type Part, type PartKind, type Terminal } from './parts/base';
import type { Stage } from './stage';
import { tidyRoute, Wire } from './wires';
import type { World } from './world';

type Mode =
  | { kind: 'idle' }
  | { kind: 'press-part'; part: Part; x: number; y: number; t: number; hit: THREE.Intersection | undefined }
  /** A part holding the finger itself, like a push button kept pressed. */
  | { kind: 'hold-part'; part: Part; point: THREE.Vector3 | null }
  | { kind: 'drag-part'; part: Part; offset: THREE.Vector3; spawned: boolean; x0: number; y0: number }
  | { kind: 'wire'; wire: Wire; from: Terminal; target: Terminal | null }
  | { kind: 'press-wire'; wire: Wire; x: number; y: number }
  | { kind: 'pan'; anchor: THREE.Vector3; tap?: { x: number; y: number } }
  | { kind: 'pinch'; d0: number; dist0: number; anchor: THREE.Vector3 };

const TAP_MOVE = 10;
const TAP_TIME = 450;

export interface InputHooks {
  /** A tap on the table itself (not on a part or wire), e.g. on a map's animal. */
  onTableTap?: (x: number, y: number) => void;
  /** A press that something on the map takes before any part or wire (a sneaking crow). */
  grabTap?: (x: number, y: number) => boolean;
  /** Is this screen point over the parts panel (where parts get put away)? */
  overTray(x: number, y: number): boolean;
  onTrayHover(on: boolean): void;
  /** Any touch at all, for idle-hint timers and audio unlock. */
  onTouch(): void;
  /** The child moved the view by hand. */
  onViewMoved?(): void;
  /** A wire a hint is pointing at; taps near it pick it over neighbours. */
  preferredWire?(): Wire | null;
  /** Repair starts with one removal. The other original connections stay put. */
  canRemoveWire?(wire: Wire): boolean;
  canStartWire?(): boolean;
  /** A part taken from the panel was released without being dragged out. */
  onSpawnTap?(part: Part): void;
}

export class Input {
  private mode: Mode = { kind: 'idle' };
  private pointerId: number | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  /** Buttons held by a second finger while the first holds another (pointer → part, where it pressed). */
  private holds = new Map<number, { part: Part; point: THREE.Vector3 | null }>();
  enabled = true;
  /** The light experiment allows moving parts and pressing the switch while preserving both loops. */
  allowWiring = true;

  constructor(
    private stage: Stage,
    private world: World,
    private hooks: InputHooks,
  ) {
    const c = stage.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.stage.zoomAt(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY);
        this.hooks.onViewMoved?.();
      },
      { passive: false },
    );
  }

  /** Part currently carried by a finger, if any. */
  get carried(): Part | null {
    return this.mode.kind === 'drag-part' ? this.mode.part : null;
  }

  get touching() {
    return this.pointers.size > 0;
  }

  get busy() {
    return this.mode.kind !== 'idle' && this.mode.kind !== 'pan' && this.mode.kind !== 'pinch';
  }

  /**
   * Nearest terminal to a screen point, within a finger-sized radius. At small
   * scales that radius reaches the middle of a little part, so a touch nearer
   * the part's centre than the terminal itself means "move the part" instead.
   */
  terminalAt(x: number, y: number, exclude?: Terminal): Terminal | null {
    let best: Terminal | null = null;
    let bestD = Infinity;
    const v = new THREE.Vector3();
    for (const t of this.world.terminals()) {
      if (t === exclude || (exclude && !fits(exclude, t))) continue;
      t.attachPoint(v);
      const p = this.stage.project(v);
      const d = Math.hypot(p.x - x, p.y - y);
      const ppu = this.stage.pixelsPerUnit(v);
      const radius = Math.max(24, ppu * 0.42);
      if (d >= radius || d >= bestD) continue;
      // (A part that cannot be moved has no such doubt: near its post is the post.)
      if (!exclude && !t.part.seated && !t.part.pinned && d > Math.max(12, ppu * 0.22)) {
        const c = this.stage.project(t.part.root.position);
        if (Math.hypot(x - c.x, y - c.y) < Math.hypot(p.x - c.x, p.y - c.y) * 0.75) continue;
      }
      best = t;
      bestD = d;
    }
    return best;
  }

  /** Is the finger on the post itself (not just within its generous reach)? */
  private onPost(t: Terminal, x: number, y: number) {
    const v = t.attachPoint();
    const p = this.stage.project(v);
    return Math.hypot(p.x - x, p.y - y) < Math.max(12, this.stage.pixelsPerUnit(v) * 0.2);
  }

  private down(e: PointerEvent) {
    this.hooks.onTouch();
    if (!this.enabled) return;
    e.preventDefault();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // A second finger turns a pan (or a not-yet-moved press) into a pinch.
    if (this.pointers.size === 2 && (this.mode.kind === 'pan' || this.mode.kind === 'idle' || this.mode.kind === 'press-part' || this.mode.kind === 'press-wire')) {
      this.startPinch();
      return;
    }
    // A second finger on another button while one is held: both held at once (a two-hand press).
    if (this.mode.kind === 'hold-part' && this.pointers.size === 2) {
      const hit = this.stage.raycast(e.clientX, e.clientY, this.world.parts.flatMap((p) => p.pickables))[0];
      const part = hit?.object.userData.part as Part | undefined;
      if (part && part.pressStart(hit!.object, hit!.point)) {
        this.holds.set(e.pointerId, { part, point: hit!.point });
        this.world.markDirty();
        this.world.emit({ type: 'switch', part });
      }
      return;
    }
    if (this.pointerId !== null || this.pointers.size > 1) return;
    const { clientX: x, clientY: y } = e;
    if (this.hooks.grabTap?.(x, y)) return;
    this.pointerId = e.pointerId;

    // A finger right on a button, an arrow or a key presses it, even when a post is within reach
    // (on a small lever the posts' reach covers its arrows); only a touch on the post itself starts a wire.
    const hit = this.stage.raycast(x, y, this.world.parts.flatMap((p) => p.pickables))[0];
    const part = hit?.object.userData.part as Part | undefined;
    const control = !!part && part.controlAt(hit!.object, hit!.point);
    const t = this.allowWiring && this.hooks.canStartWire?.() !== false ? this.terminalAt(x, y) : null;
    if (t && !(control && !this.onPost(t, x, y))) return this.startWire(t);

    // Wires lie on top of parts, so they get the first look — except over a
    // button or key, where the press goes to the part (unless a hint is
    // pointing at that very wire).
    let wire = this.allowWiring ? this.wireAt(x, y) : null;
    if (wire && control && wire !== this.hooks.preferredWire?.()) wire = null;
    if (wire) this.mode = { kind: 'press-wire', wire, x, y };
    else if (part && part.pressStart(hit!.object, hit!.point)) {
      this.mode = { kind: 'hold-part', part, point: hit!.point };
      this.world.markDirty();
      this.world.emit({ type: 'switch', part });
    } else if (part) this.mode = { kind: 'press-part', part, x, y, t: performance.now(), hit };
    else {
      const anchor = this.stage.screenToPlane(x, y);
      if (anchor) this.mode = { kind: 'pan', anchor, tap: { x, y } };
    }
  }

  /** A new wire from this post, following the finger. */
  private startWire(t: Terminal) {
    const wire = new Wire(t);
    wire.freeEnd = t.attachPoint();
    this.stage.world.add(wire.group);
    this.world.loose.add(wire);
    this.mode = { kind: 'wire', wire, from: t, target: null };
    for (const o of this.world.terminals()) o.setHighlight(o === t ? 'target' : fits(t, o) ? 'available' : 'none');
    this.world.emit({ type: 'wireStart', terminal: t });
  }

  /**
   * The wire under a finger, judged on screen: the closest one within reach,
   * newest first on a tie. A wire a hint is pointing at wins whenever the
   * finger is near it, even where other wires cross it.
   */
  wireAt(x: number, y: number): Wire | null {
    const dist = (w: Wire) => {
      const pts = w.samples(32).map((p) => this.stage.project(p));
      let d = Infinity;
      for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(x, y, pts[i - 1], pts[i]));
      return d;
    };
    const preferred = this.hooks.preferredWire?.();
    if (preferred && this.world.wires.includes(preferred) && this.hooks.canRemoveWire?.(preferred) !== false && dist(preferred) < 34) return preferred;
    let best: Wire | null = null;
    let bestD = 16;
    for (let i = this.world.wires.length - 1; i >= 0; i--) {
      const w = this.world.wires[i];
      if (w.fixed || this.hooks.canRemoveWire?.(w) === false) continue;
      const d = dist(w);
      if (d < bestD - 3) {
        best = w;
        bestD = d;
      }
    }
    return best;
  }

  private startPinch() {
    const [a, b] = [...this.pointers.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const anchor = this.stage.screenToPlane(mid.x, mid.y);
    if (!anchor) return;
    this.mode = { kind: 'pinch', d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), dist0: this.stage.distance, anchor };
    this.pointerId = null;
  }

  /** Start dragging a brand-new part straight from the parts panel. */
  spawnFromTray(kind: PartKind, e: PointerEvent, color?: LightColor) {
    this.hooks.onTouch();
    if (!this.enabled || this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const at = this.stage.screenToPlane(e.clientX, e.clientY) ?? new THREE.Vector3();
    const part = this.world.addPart(kind, at.x, at.z, { color });
    part.setDragging(true);
    const offset = new THREE.Vector3(0, 0, 0.3);
    this.mode = { kind: 'drag-part', part, offset, spawned: true, x0: e.clientX, y0: e.clientY };
    this.world.emit({ type: 'pickup', part });
    this.dragTo(part, e.clientX, e.clientY, offset);
  }

  private move(e: PointerEvent) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = this.mode;
    if (m.kind === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
      this.stage.setDistance((m.dist0 * m.d0) / d);
      this.stage.panTo(m.anchor, (a.x + b.x) / 2, (a.y + b.y) / 2);
      this.hooks.onViewMoved?.();
      return;
    }
    if (e.pointerId !== this.pointerId) return;
    const { clientX: x, clientY: y } = e;
    switch (m.kind) {
      case 'hold-part': {
        if (m.part.holdPlane !== null) {
          const p = this.stage.screenToPlane(x, y, m.part.holdPlane);
          if (p) m.part.pressMove(null, p);
        } else {
          const hit = this.stage.raycast(x, y, m.part.pickables)[0];
          if (hit) m.part.pressMove(hit.object, hit.point);
        }
        break;
      }
      case 'pan':
        this.stage.panTo(m.anchor, x, y);
        this.hooks.onViewMoved?.();
        break;
      case 'press-part': {
        if (Math.hypot(x - m.x, y - m.y) > TAP_MOVE && m.part.seated && m.part.terminals.length && this.allowWiring && this.hooks.canStartWire?.() !== false) {
          // On its ring: a drag from it is a wire from its post nearest the finger's start.
          const v = new THREE.Vector3();
          const near = [...m.part.terminals].sort((a, b) => {
            const pa = this.stage.project(a.attachPoint(v)), da = Math.hypot(pa.x - m.x, pa.y - m.y);
            const pb = this.stage.project(b.attachPoint(v)), db = Math.hypot(pb.x - m.x, pb.y - m.y);
            return da - db;
          })[0];
          this.startWire(near);
          break;
        }
        if (Math.hypot(x - m.x, y - m.y) > TAP_MOVE && (m.part.pinned || m.part.seated)) {
          // Built into the map: dragging it moves the view instead.
          const anchor = this.stage.screenToPlane(m.x, m.y);
          this.mode = anchor ? { kind: 'pan', anchor } : { kind: 'idle' };
          break;
        }
        if (Math.hypot(x - m.x, y - m.y) > TAP_MOVE) {
          const at = this.stage.screenToPlane(m.x, m.y) ?? new THREE.Vector3();
          const offset = m.part.root.position.clone().sub(at).setY(0);
          m.part.setDragging(true);
          this.mode = { kind: 'drag-part', part: m.part, offset, spawned: false, x0: m.x, y0: m.y };
          this.world.emit({ type: 'pickup', part: m.part });
          this.dragTo(m.part, x, y, offset);
        }
        break;
      }
      case 'drag-part':
        this.dragTo(m.part, x, y, m.offset);
        this.hooks.onTrayHover(!m.part.locked && this.hooks.overTray(x, y));
        break;
      case 'wire': {
        const target = this.terminalAt(x, y, m.from);
        if (target !== m.target) {
          m.target?.setHighlight('available');
          target?.setHighlight('target');
          m.target = target;
        }
        if (target) m.wire.freeEnd = target.attachPoint();
        else {
          const p = this.stage.screenToPlane(x, y, 0.5);
          if (p) m.wire.freeEnd = p;
          // Lay the cable where the finger goes.
          const g = this.stage.screenToPlane(x, y);
          const route = m.wire.route;
          const last = route.at(-1) ?? m.from.attachPoint().setY(0);
          if (g && g.distanceTo(last) > 0.4) route.push(g.setY(0));
        }
        break;
      }
      case 'press-wire':
        if (Math.hypot(x - m.x, y - m.y) > TAP_MOVE) {
          // A drag that began on a wire lying over a part moves the part;
          // over bare table it pans.
          const hit = this.stage.raycast(m.x, m.y, this.world.parts.flatMap((p) => p.pickables))[0];
          const part = hit?.object.userData.part as Part | undefined;
          if (part && !part.pinned) {
            const at = this.stage.screenToPlane(m.x, m.y) ?? new THREE.Vector3();
            const offset = part.root.position.clone().sub(at).setY(0);
            part.setDragging(true);
            this.mode = { kind: 'drag-part', part, offset, spawned: false, x0: m.x, y0: m.y };
            this.world.emit({ type: 'pickup', part });
            this.dragTo(part, x, y, offset);
          } else {
            const anchor = this.stage.screenToPlane(m.x, m.y);
            this.mode = anchor ? { kind: 'pan', anchor } : { kind: 'idle' };
          }
        }
        break;
    }
  }

  private dragTo(part: Part, x: number, y: number, offset: THREE.Vector3) {
    const p = this.stage.screenToPlane(x, y);
    if (!p) return;
    part.root.position.set(p.x + offset.x, 0, p.z + offset.z);
    this.world.clamp(part);
    // A cable laid by hand can't follow a moved part: its wires lay themselves again.
    for (const w of this.world.wires) if (w.route.length && part.terminals.some((t) => w.touches(t))) w.route = [];
  }

  private up(e: PointerEvent, cancelled = false) {
    this.pointers.delete(e.pointerId);
    const extra = this.holds.get(e.pointerId);
    if (extra) {
      this.holds.delete(e.pointerId);
      extra.part.pressEnd(extra.point);
      this.world.markDirty();
      this.world.emit({ type: 'switch', part: extra.part });
      return;
    }
    const m = this.mode;
    if (m.kind === 'pinch') {
      if (this.pointers.size < 2) {
        // Carry on panning with the finger that stayed down.
        const [rest] = [...this.pointers.entries()];
        if (rest) {
          const anchor = this.stage.screenToPlane(rest[1].x, rest[1].y);
          this.pointerId = rest[0];
          this.mode = anchor ? { kind: 'pan', anchor } : { kind: 'idle' };
        } else {
          this.mode = { kind: 'idle' };
          this.pointerId = null;
        }
      }
      return;
    }
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.mode = { kind: 'idle' };
    const { clientX: x, clientY: y } = e;
    switch (m.kind) {
      case 'press-part':
        if (!cancelled && performance.now() - m.t < TAP_TIME) {
          if (m.part.tap(m.hit?.object, m.hit?.point)) {
            this.world.markDirty();
            this.world.emit({ type: 'switch', part: m.part });
          }
        }
        break;
      case 'hold-part':
        m.part.pressEnd(m.point);
        this.world.markDirty();
        this.world.emit({ type: 'switch', part: m.part });
        break;
      case 'drag-part': {
        m.part.setDragging(false);
        this.hooks.onTrayHover(false);
        if (m.spawned && !cancelled && Math.hypot(x - m.x0, y - m.y0) < TAP_MOVE * 2 && this.hooks.onSpawnTap) {
          this.hooks.onSpawnTap(m.part);
          this.world.emit({ type: 'drop', part: m.part });
        } else if (!m.part.locked && this.hooks.overTray(x, y)) {
          this.world.removePart(m.part);
        } else {
          this.world.clamp(m.part);
          this.world.separate(m.part);
          this.world.emit({ type: 'drop', part: m.part });
        }
        break;
      }
      case 'wire': {
        for (const t of this.world.terminals()) t.setHighlight('none');
        const target = cancelled ? null : m.target;
        if (target) m.wire.route = tidyRoute(m.from.attachPoint(), target.attachPoint(), m.wire.route);
        if (target && this.world.attachWire(m.wire, target)) {
          target.snap();
          m.from.snap();
        } else {
          // Still in world.loose, which animates it out.
          m.wire.remove();
          this.world.emit({ type: 'wireCancel' });
        }
        break;
      }
      case 'press-wire':
        if (!cancelled) this.world.removeWire(m.wire);
        break;
      case 'pan':
        if (!cancelled && m.tap && Math.hypot(x - m.tap.x, y - m.tap.y) < TAP_MOVE) this.hooks.onTableTap?.(x, y);
        break;
    }
  }
}

/** Distance from point (x, y) to the segment a–b, in pixels. */
function segDist(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
