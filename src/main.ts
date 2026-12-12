import * as THREE from 'three';
import './style.css';
import { Sfx } from './audio';
import { clearSpot, freeSpot, hintKey, partsOnScreen, isProblem, levelHint, plannedWires, problemHint, sandboxHint, type Hint } from './hints';
import { Fx } from './fx';
import { CITY_MODELS, CITY_TRAY, CityMap } from './city';
import { FACTORY_MODELS, FACTORY_TRAY, FactoryMap } from './factory';
import { keepMachinePicture, machinePictures, MACHINES } from './machines';
import { FARM_MODELS, FARM_TRAY, FARM_TRAY_TWO, FarmMap } from './farm';
import type { MapHooks, MapProgress, StoryMap } from './storymap';
import { loadGround } from './ground';
import { forgetKits, loadKit } from './kit';
import { TerminalBatch } from './terminals';
import { Hud, MAPS as HUD_MAPS } from './hud';
import { Input } from './input';
import { chainWorks, FREE_PLAY, LEVELS, type Level } from './levels';
import { fits, Part, type PartKind, type PartSound, type Terminal } from './parts/base';
import type { BandVoice } from './audio';
import { Bells, Maracas, Piano, Tuba } from './parts/band';
import { Drum, MusicBox } from './parts/extra';
import { WaterMill } from './parts/mech';
import { fitGear, fitPipe, Gear, Pipe, Press, runPipes, turnGears } from './parts/factory';
import { blowWind, Pinwheel } from './parts/wind';
import { Belt, interact, Laser, Launcher, Magnet, Mirror, tracePath } from './parts/chain';
import { Lathe, WireBox } from './parts/workshop';
import { Album, type Sticker } from './album';
import { Delivery, chooseBear, portrait, type Paint } from './delivery';
import { displayBear, shopView } from './shop';
import { Shelf } from './shelf';
import { deleteInvention, loadInventions, saveInvention, toggleFavorite } from './inventions';
import { capture, keepPlace, placeKept, restore, restoreWire, snapshot, type Invention } from './saves';
import { FireTruck, Helicopter, RaceTrack, TrafficLight } from './parts/fun';
import { FerrisWheel } from './parts/city';
import { Dynamo } from './parts/more';
import { loadModels, releaseUnused } from './parts/assets';
import { ALL_ITEMS, createPart, GROUPS, itemKey, itemOf, MODEL_NAMES } from './parts/catalog';
import { PerfMeter } from './perf';
import { releaseScene } from './scene-resources';
import { Stage } from './stage';
import { loadProgress, saveProgress } from './storage';
import { monitorOffline } from './offline';
import { experiment, PowerStudy, powerTable, type Supply, LightStudy, lightTable, originalLink, repairHint, sameLinks, sensorTarget, type Output, type Table } from './experiment';
import { renderThumbs, thumb } from './thumbs';
import { drawTraces } from './traces';
import { Voice, type PhraseId } from './voice';
import { Wire } from './wires';
import { LIGHT } from './parts/models';
import { C } from './theme';
import { PARAMS } from './circuit/solver';
import { isActive, World } from './world';

const loaderFill = document.querySelector<HTMLElement>('.loader-fill')!;
const setLoad = (f: number) => (loaderFill.style.transform = `scaleX(${f})`);

// Part labels are drawn with the UI face, so wait for it (but never for long).
await Promise.race([
  Promise.all([document.fonts.load('700 20px "Fira Sans Condensed"'), document.fonts.load('600 20px "Fira Sans Condensed"')]),
  new Promise((r) => setTimeout(r, 1500)),
]).catch(() => {});

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const stage = new Stage(canvas);
const world = new World(stage);
const posts = new TerminalBatch();
stage.world.add(posts.root);
const sfx = new Sfx();
const fx = new Fx();
stage.scene.add(fx.group);
const voice = new Voice();
sfx.onReady = (ctx, out) => voice.attach(ctx, out);
const progress = loadProgress();
sfx.setMuted(!progress.sound);
voice.enabled = progress.sound;
setLoad(0.35);

await loadModels(MODEL_NAMES);
setLoad(0.55);
renderThumbs(ALL_ITEMS);
setLoad(0.75);
// One of each part, lit and dark, so every shader variant is ready before play.
stage.warmUp(
  ALL_ITEMS.flatMap((it) => {
    const on = createPart(it.kind, it.color);
    on.state = { level: 1, current: 0.3, voltage: 2, reversed: false, shorted: false };
    on.closed = true;
    on.update(0.1);
    const off = createPart(it.kind, it.color);
    off.update(0.1);
    return [on.root, off.root];
  }),
);

const traces = document.getElementById('traces') as unknown as SVGSVGElement;
drawTraces(traces);
window.addEventListener('resize', () => drawTraces(traces));
// After the iPad turns, wait for the real new size, then lay out again and fit the parts to the new shape.
let lastWide = innerWidth > innerHeight;
window.addEventListener('resize', () => {
  const wide = innerWidth > innerHeight;
  if (wide !== lastWide) {
    const scene = sceneId;
    const turn = performance.now();
    setTimeout(() => {
      if (trip || scene !== sceneId || input.touching || input.busy || lastTouch > turn || stage.ownLook > turn) return;
      if (map) {
        map.refocus(true);
        focusPuzzle(currentHint);
      } else frameParts();
    }, 350);
  }
  lastWide = wide;
});

// Navigation invalidates pending loads immediately. Only a committed scene owns feedback.
let navigation = 0;
let loadingMap = -1;
let firstFanOffer = false;
let sceneId = 0;
let level: Level = LEVELS[0];
/** The map open now (null on the workbench), and which one it is. */
let map: StoryMap | null = null;
let mapName: MapName | null = null;
/** On a map the view comes in closer than on the workbench. */
const MAP_PPU = 62;
/** How close the view comes on this map: the factory's levers, tiles and sockets are small things to press, so closer. */
const mapPpu = () => (mapName === 'factory' ? 92 : MAP_PPU);
/** A close-up the map asked for, shown once the finger is off the table. */
let mapFocus: THREE.Vector3[] | null = null;
let snapSaid = 0;
let mapScore = '';

/** The maps to play on: the farm and the city. */
type MapName = 'farm' | 'city' | 'factory';
const mapLevel = (id: MapName, title: string, task: string, icon: PartKind, intro: PhraseId, winPhrase: PhraseId): Level => ({
  id,
  title,
  task,
  icon,
  parts: [],
  tray: [],
  chain: [],
  sandbox: true,
  intro,
  winPhrase,
  goal: () => false,
});
const MAPS: Record<MapName, { level: Level; models: string[]; tray(): Level['tray']; make(hooks: MapHooks): StoryMap; move: PhraseId }> = {
  farm: {
    level: mapLevel('farm', 'Ферма', 'Помоги животным', 'pump', 'farmIntro', 'morning'),
    models: FARM_MODELS,
    // The second day's parts come into the drawers with it (and one more LED for the geese).
    tray: () => [...FARM_TRAY.map((t) => (t.kind === 'led' ? { ...t, count: t.count + 1 } : t)), ...FARM_TRAY_TWO],
    make: (hooks) => new FarmMap(stage, world, hooks),
    move: 'farmMove',
  },
  city: {
    level: mapLevel('city', 'Город', 'Помоги жителям', 'trafficLight', 'cityIntro', 'cityDone'),
    models: CITY_MODELS,
    tray: () => CITY_TRAY,
    make: (hooks) => new CityMap(stage, world, hooks),
    move: 'cityMove',
  },
  factory: {
    level: mapLevel('factory', 'Завод', 'Запусти фабрику игрушек', 'gearMotor', 'factoryIntro', 'factoryDone'),
    models: FACTORY_MODELS,
    tray: () => FACTORY_TRAY,
    make: (hooks) => new FactoryMap(stage, world, hooks),
    move: 'factoryMove',
  },
};
let won = false;
let goalHeld = 0;
let lastTouch = performance.now();
/** Asks to look somewhere (a tap on someone, the next part of the day): a reward's look does not undo them. */
let viewAsks = 0;
/** The hint whose hand the camera last went to find. */
let hintLook = '';
let hintLookAt = 0;
let levelStart = performance.now();
let hintShownOnce = false;
let currentHint: Hint | null = null;
let currentKey = '';
let spokenKey = '';
let buzzerOn = false;
let buzzerRefresh = 0;
/** How long the buzzer has been sounding, and whether it has gone quiet. */
let buzzerFor = 0;
let buzzerSoft = false;

const hud = new Hud(stage, {
  onRestart: () => {
    sfx.unlock();
    sfx.pop();
    if (study?.kind === 'power') beginStudy({ kind: 'power', power: new PowerStudy(study.power.source) });
    else if (study) beginStudy(study);
    else if (mapName) void startMap(mapName, true);
    else if (level === FREE_PLAY) replaceTable(null);
    else startLevel(level, false, true, null);
  },
  onSound: (on) => {
    sfx.unlock();
    progress.sound = on;
    sfx.setMuted(!on);
    voice.enabled = on;
    if (!on) voice.stop();
    saveProgress(progress);
  },
  onFlow: (on) => {
    Wire.showFlow = on;
  },
  onNeat: (on) => {
    sfx.unlock();
    sfx.click();
    progress.neat = on;
    Wire.neat = on;
    saveProgress(progress);
  },
  onNight: (on) => {
    if (study && study.kind !== 'repair') {
      stage.setNight(on);
      applyNight(on);
      hud.setNight(on);
      return;
    }
    progress.night = on;
    stage.setNight(on);
    Part.night = on;
    Wire.glow = on ? 0.7 : 1.4;
    saveProgress(progress);
  },
  onZoom: (f) => {
    if (map) {
      lastTouch = performance.now();
      mapFocus = null;
      viewAsks++;
    }
    stage.zoomBy(f);
  },
  onResetView: () => {
    if (map) {
      lastTouch = stage.ownLook = performance.now();
      mapFocus = null;
      viewAsks++;
    }
    frameParts();
  },
  onReplay: () => {
    sfx.unlock();
    if (study) voice.say(study.kind === 'repair' || study.kind === 'power' ? studyPhrase(study) : study.light.repeat(), 0);
    else if (map) map.replay();
    else voice.say(level.intro, 0);
  },
  onPickLevel: (l) => {
    sfx.unlock();
    sfx.pop();
    startLevel(l);
  },
  onNext: () => {
    sfx.unlock();
    sfx.pop();
    if (firstFanOffer) return startLevel(LEVELS[1]);
    if (level.machine) {
      const k = MACHINES.indexOf(level);
      return startLevel(MACHINES[k + 1] ?? FREE_PLAY);
    }
    const i = LEVELS.indexOf(level);
    startLevel(i >= 0 && i < LEVELS.length - 1 ? LEVELS[i + 1] : FREE_PLAY);
  },
  bodiesOnScreen: () => partsOnScreen(world),
  wiresOnScreen: () => world.wires.flatMap((w) => w.samples(12).map((p) => stage.project(p))),
  onPickMap: (id) => {
    sfx.unlock();
    if (id === 'open') return voice.say('mapPick', 0);
    sfx.pop();
    // A locked card only says "soon" (it used to start its map anyway).
    if (!HUD_MAPS.find((mp) => mp.id === id)?.open) return voice.say('soon', 0);
    if (id === 'farm' || id === 'city' || id === 'factory') void startMap(id);
    else if (id === 'lab') startLevel(FREE_PLAY);
    else voice.say('soon', 0);
  },
  onSpawn: (item, e) => {
    input.spawnFromTray(item.kind, e, item.color);
    voice.say(item.say, 3000);
  },
  // "This one is gone, but I need it": the one already out on the map comes
  // over to the ring that wants it (or, on the workbench, says where it is).
  onEmpty: (item) => {
    const got = map?.fetch(item.kind);
    const part = got?.part ?? world.parts.find((p) => p.kind === item.kind && !p.pinned);
    if (!part) return;
    part.hop();
    stage.glance(got?.to ?? part.root.position);
    voice.say(got?.to ? 'fetchHere' : 'onTable', 0);
  },
});
const album = new Album();
const delivery = new Delivery();
const shop = () => delivery.bear ?? (progress.done.has('factory') ? undefined : null);
// Earlier builds offered the city before the last box reached the lorry.
if (progress.done.has('factory')) album.earn('factory:lorry2');
for (const m of MACHINES) if (progress.done.has(m.id)) album.earn(`machine:${m.id}`);
const shelf = new Shelf(album, {
  shop,
  onTrip: visitShop,
  onSticker: phrase => {
    sfx.unlock();
    sfx.pop();
    voice.say(phrase, 0);
  },
  onFind: st => {
    sfx.unlock();
    sfx.pop();
    const [place, who] = (st.id === 'socketBoard' ? 'factory:robot' : st.id).split(':');
    if (place === 'farm' || place === 'city' || place === 'factory') {
      if (map && mapName === place) map.visitSticker(who);
      else void startMap(place, false, undefined, who);
    } else if (st.id === 'chain') {
      startLevel(LEVELS.find(l => l.id === 'workshop')!);
    } else {
      if (level !== FREE_PLAY || map) startLevel(FREE_PLAY, true, false);
      lastTouch = performance.now();
      setHint(null);
      hud.revealItem(st.id);
      voice.say(st.say, 0);
    }
  },
  onAlbum: () => {
    sfx.unlock();
    sfx.pop();
    if (shop() === undefined) return voice.say('bearChoose', 0);
    voice.say(album.count === album.total ? 'albumFull' : album.count ? 'album' : 'albumIntro', 0);
  },
  onInventions: (empty) => {
    sfx.unlock();
    sfx.pop();
    voice.say(empty ? 'inventionsEmpty' : 'inventions', 0);
  },
  onStudy: (kind, original) => {
    if (kind === 'power') beginStudy({ kind, power: new PowerStudy('battery') });
    else if (kind === 'try') beginStudy({ kind, output: 'ferris' });
    else if (original) beginStudy({ kind, original });
  },
  onSave: () => {
    sfx.unlock();
    const inv = capture(world, tablePicture());
    if (!inv || !saveInvention(inv)) {
      sfx.noPower();
      if (!inv) voice.say('inventionsEmpty', 0);
      return inv ? 'full' : 'empty';
    }
    sfx.star();
    voice.say('saved', 0);
    return 'saved';
  },
  onFavorite: id => {
    const ok = toggleFavorite(id);
    if (ok) sfx.pop();
    return ok;
  },
  onLoad: (inv) => {
    sfx.unlock();
    sfx.pop();
    replaceTable(inv);
    voice.say('loaded', 0);
  },
  onDelete: (inv, sure) => {
    sfx.unlock();
    if (!sure) return voice.say('deleteAgain', 0);
    sfx.pop();
    deleteInvention(inv.id);
  },
  inventions: () => loadInventions(),
  onMachines: () => {
    sfx.unlock();
    sfx.pop();
    voice.say('machinesIntro', 0);
  },
  onMachine: (m) => {
    sfx.unlock();
    sfx.pop();
    startLevel(m);
  },
  machines: () => {
    const pics = machinePictures();
    return MACHINES.map((m) => ({ level: m, done: progress.done.has(m.id), pic: pics[m.id] }));
  },
});

/** A small picture of the parts on the table, as they are on screen now. */
function tablePicture(): string {
  posts.update(world.parts);
  stage.render();
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of partsOnScreen(world)) {
    box.x0 = Math.min(box.x0, c.x - c.r);
    box.y0 = Math.min(box.y0, c.y - c.r * 1.5);
    box.x1 = Math.max(box.x1, c.x + c.r);
    box.y1 = Math.max(box.y1, c.y + c.r);
  }
  return snapshot(stage.renderer.domElement, Number.isFinite(box.x0) ? box : undefined);
}

/** Give a sticker (once): it flies from the spot into the album. */
function earnSticker(id: string, at: THREE.Vector3, delay = 0) {
  const st: Sticker | null = album.earn(id);
  if (!st) return;
  const owner = sceneId;
  setTimeout(() => {
    if (owner !== sceneId) return shelf.updateCount();
    shelf.fly(st, stage.project(at));
    setTimeout(() => owner === sceneId && sfx.star(), 250);
    if (!voice.busy && !hud.choosingMap && navigation !== loadingMap) voice.say('newSticker', 0);
  }, delay);
}

/** Is this part doing its job right now (for its sticker)? */
function working(p: Part): boolean {
  if (p.state.shorted) return false;
  if (isActive(p) || p.triggered) return true;
  if (p instanceof Lathe) return p.speed === 'ok';
  if (p instanceof WireBox) return p.closed;
  if (p.kind === 'reverser' || p.kind === 'panel' || p.kind === 'socketBoard') {
    // These switches and sockets are composed of individually solved branches.
    return p.elements().some(e => {
      const amps = Math.abs(world.result?.elements.get(e.id)?.current ?? 0);
      return amps > 0.01 && amps <= PARAMS.shortCurrent;
    });
  }
  if (p instanceof Gear) return p.spinning;
  if (p instanceof Press) return p.stamps > 0;
  if (p instanceof Pipe) return p.flowing;
  if (p instanceof Mirror) return world.parts.some((l) => l instanceof Laser && isActive(l) && tracePath(world.parts, l).via.includes(p.id));
  if (p instanceof Pinwheel) return p.wind > 0.3;
  if (p.kind === 'tester') return Math.abs(p.state.voltage) > 0.5;
  return Math.abs(p.state.current) > 0.02;
}

let stickerT = 0;
function watchStickers(dt: number) {
  stickerT -= dt;
  if (stickerT > 0) return;
  stickerT = 0.5;
  for (const p of world.parts) {
    // Shaped plugs only exist on the factory robots. The lab board has
    // no compatible load. Let a correctly powered factory board count too.
    if (p.pinned && p.kind !== 'socketBoard') continue;
    const key = itemKey(itemOf(p));
    if (!album.has(key) && working(p)) earnSticker(key, p.root.localToWorld(new THREE.Vector3(0, 1, 0)), 950);
  }
}

/** The camera operator glances at things that happen off screen, unless a finger is busy. */
function glance(at: THREE.Vector3) {
  if (performance.now() - lastTouch < 2500 || input.busy || input.touching) return;
  stage.glance(at);
}

hud.setSound(progress.sound);
hud.setNight(progress.night);
hud.setNeat(progress.neat);
Wire.neat = progress.neat;
stage.setNight(progress.night);
Part.night = progress.night;
Wire.glow = progress.night ? 0.7 : 1.4;
const perf = new PerfMeter(stage, document.querySelector('.brand')!);
// Which version this is, small in a corner, so a test on the tablet knows what it is looking at.
const buildTag = document.createElement('div');
buildTag.className = 'build-tag';
buildTag.textContent = `версия ${__BUILD__}`;
document.body.append(buildTag);

const input = new Input(stage, world, {
  overTray: (x, y) => hud.overTray(x, y),
  onTrayHover: (on) => hud.setTrash(on),
  onTouch: () => {
    sfx.unlock();
    lastTouch = performance.now();
    if (map) stage.stopFraming();
  },
  onViewMoved: () => {
    lastTouch = performance.now();
    if (map) {
      mapFocus = null;
      viewAsks++;
    }
  },
  preferredWire: () => hintedWire(),
  canStartWire: () => study?.kind !== 'repair' || study.phase === 'fix',
  canRemoveWire: wire => study?.kind !== 'repair' || study.phase === 'choose' ||
    (study.phase === 'fix' && !originalLink(world, study.original, wire)),
  grabTap: (x, y) => !!map?.grabTap(x, y),
  onTableTap: (x, y) => {
    map?.tapAt(x, y);
  },
  // A tap on a drawer item (no drag) puts the part in a free spot.
  onSpawnTap: (part) => {
    const spot = map?.spotFor(part);
    if (map && !spot) return backToDrawer(part);
    const at = spot ?? freeSpot(world);
    part.root.position.set(at.x, 0, at.z);
    world.separate(part);
    part.appear();
  },
});

stage.onResize = (flipped) => {
  drawTraces(traces);
  hud.layout();
  if (trip) return frameShop();
  if (flipped) {
    if (map) map.refocus(true);
    else frameParts();
  }
};

function frameParts(instant = false) {
  if (map) return stage.frame(map.bounds(), instant);
  const pts: THREE.Vector3[] = [];
  for (const p of world.parts) {
    const c = p.root.position;
    pts.push(c.clone().add(new THREE.Vector3(-p.radius, 0, -p.radius * 0.8)), c.clone().add(new THREE.Vector3(p.radius, 0, p.radius * 0.8)));
  }
  // Leave room for parts that will come from the panel.
  if (level.tray.length && level !== FREE_PLAY) pts.push(new THREE.Vector3(4, 0, -2), new THREE.Vector3(4, 0, 2));
  if (!pts.length) pts.push(new THREE.Vector3(-5, 0, -3), new THREE.Vector3(5, 0, 3));
  stage.frame(pts, instant, starterPair() || study ? 62 : undefined);
}

function preplaced(kind: PartKind) {
  return level.parts.filter((p) => p.kind === kind).length;
}

function trayLeft(kind: PartKind): number {
  const offer = level.tray.find((t) => t.kind === kind);
  if (!offer) return 0;
  if (!Number.isFinite(offer.count)) return Infinity;
  const placed = world.parts.filter((p) => p.kind === kind).length - preplaced(kind);
  return offer.count - placed;
}

function refreshTray() {
  const left: Partial<Record<PartKind, number>> = {};
  for (const t of level.tray) left[t.kind] = trayLeft(t.kind);
  hud.updateTray(left);
}

function leaveMap() {
  if (!map) return;
  map.dispose();
  map = null;
  mapName = null;
  hud.setMapMode(null);
  stage.setNight(progress.night);
  applyNight(progress.night);
}

/** Night look of glows, wires and effects (the stage's own light is set separately). */
function applyNight(on: boolean) {
  Part.night = on;
  Wire.glow = on ? 0.7 : 1.4;
}

/** Open a map (loading its models the first time); `fresh` starts its story over. */
/** A part no ring on the map wants now goes back into its drawer (maps are not for putting things anywhere). */
function backToDrawer(part: Part) {
  setTimeout(() => {
    if (!world.parts.includes(part)) return;
    world.removePart(part);
    voice.say('notNeeded', 4000);
  }, 250);
}

/** Everyone on a map is helped: a card that says so, and where to go next. */
function mapDone(name: MapName) {
  const order: MapName[] = ['farm', 'city', 'factory'];
  const next = order.slice(order.indexOf(name) + 1).find((id) => HUD_MAPS.find((mp) => mp.id === id)?.open);
  const card = HUD_MAPS.find((mp) => mp.id === (next ?? 'lab'))!;
  const choice = name === 'factory' ? chooseBear(visitShop) : undefined;
  voice.say(choice ? 'bearChoose' : 'mapAllDone', 0);
  hud.showMapDone(MAPS[name].level.title, card, () => {
    sfx.pop();
    if (next) void startMap(next);
    else startLevel(FREE_PLAY);
  }, () => {
    sfx.pop();
    void startMap(name, true);
  }, choice);
}

function visitShop(paint: Paint) {
  sfx.unlock();
  sfx.pop();
  void startMap('city', false, paint);
}

let trip: { display: ReturnType<typeof displayBear>; elapsed: number; panel: HTMLElement } | undefined;
function showTrip(display: ReturnType<typeof displayBear>, paint: Paint) {
  const panel = document.createElement('section');
  panel.className = 'shop-trip';
  panel.setAttribute('aria-label', 'Поездка в город');
  panel.innerHTML = `<div class="trip-label"><img src="${portrait(paint)}" alt="">Завод <span>→</span> Город</div>
    <div class="trip-actions"><button class="trip-repeat" aria-label="Повторить поездку" hidden>⟲</button>
    <button class="trip-play">Играть в городе ▶</button></div>`;
  document.body.classList.add('on-trip');
  document.getElementById('hud')!.append(panel);
  const repeat = panel.querySelector<HTMLButtonElement>('.trip-repeat')!;
  repeat.onclick = () => {
    if (!trip) return;
    trip.elapsed = 0;
    display.pose(0);
    repeat.hidden = true;
    voice.say('bearRide', 0);
  };
  panel.querySelector<HTMLButtonElement>('.trip-play')!.onclick = () => {
    closeTrip();
    lastTouch = performance.now();
    map?.refocus(true);
    map?.replay();
  };
  trip = { display, elapsed: 0, panel };
  mapFocus = null;
  posts.update(world.parts);
  fx.shine([]);
  sfx.setHall(0);
  sfx.setFan(0);
  sfx.setWater(0);
  sfx.setEngine(0);
  sfx.setSiren(false);
  sfx.setBuzzer(false);
  sfx.tickBand({ melody: false, tuba: false, bells: false, maracas: false, piano: false, drum: false });
  buzzerOn = false;
  frameShop();
  voice.say('bearRide', 0);
}

function frameShop() {
  if (!trip) return;
  stage.setInsets({ left: 6, right: 6, top: 42, bottom: 58 });
  stage.frame(shopView, true, 106);
}
window.addEventListener('resize', frameShop);

function closeTrip() {
  if (!trip) return;
  trip.display.pose(6);
  const van = trip.display.van;
  if (van) {
    van.removeFromParent();
    releaseScene([van], stage.scene);
  }
  trip.panel.remove();
  document.body.classList.remove('on-trip');
  trip = undefined;
  hud.layout();
  voice.stop();
}

function advanceTrip(dt: number) {
  if (!trip) return;
  const { elapsed, display, panel } = trip;
  trip.elapsed += dt;
  display.pose(trip.elapsed);
  if (elapsed < 3.55 && trip.elapsed >= 3.55) {
    fx.sparkle(display.stand.clone().setY(1.1), '#ffce57', 22, 1.05);
    sfx.star();
    voice.say('bearArrive', 0);
  }
  if (elapsed < 5.6 && trip.elapsed >= 5.6) panel.querySelector<HTMLButtonElement>('.trip-repeat')!.hidden = false;
}

async function startMap(name: MapName, fresh = false, shipment?: Paint, sticker?: string) {
  hud.hideMapDone();
  const request = ++navigation;
  loadingMap = request;
  voice.stop();
  setHint(null);
  const def = MAPS[name];
  const paint = name === 'city' ? shipment ?? delivery.bear : undefined;
  // The city's lawns borrow the farm's painted flowers and shrubs; the factory's yard the farm's grass and trees and the city's paving and road.
  await Promise.all([
    loadModels(def.models),
    paint ? loadModels(shipment ? ['factory-product-bear', 'factory-delivery-lorry'] : ['factory-product-bear']) : null,
    loadGround(),
    loadKit(name),
    name === 'city' ? loadKit('farm', ['tuft-card', 'flower-card', 'shrub-card', 'blob-shadow']) : null,
    name === 'factory' ? loadKit('farm', ['grass-main', 'tree-oak-card', 'tree-pine-card', 'bush-card', 'blob-shadow']) : null,
    name === 'factory' ? loadKit('city', ['paving-main', 'road-strip', 'kerb-strip']) : null,
  ]);
  if (request !== navigation) return;
  loadingMap = -1;
  changeScene();
  forgetKits(name === 'city' ? ['city', 'farm'] : name === 'factory' ? ['factory', 'farm', 'city'] : [name]);
  // A view asked for by the map just left is not this one's.
  mapFocus = null;
  level = def.level;
  won = false;
  goalHeld = 0;
  hintShownOnce = false;
  level.tray = def.tray();
  hud.setLevel(level, progress.done);
  const m = (map = def.make({
    say: (id, then) => {
      if (request !== navigation || hud.choosingMap) return;
      if (then) voice.sayThen(id, then);
      else voice.say(id, 0);
    },
    cue: (name) => voice.cue(name),
    chime: () => sfx.star(),
    cheer: (at) => {
      const s = stage.project(at);
      hud.burst(s.x, s.y, 50);
    },
    done: () => {
      sfx.win();
      hud.celebrate();
      progress.done.add(name);
      saveProgress(progress);
      // Then the way on: the next map (or the workbench), or this one again.
      // The closing line can outlast the celebration. Bound the wait if a
      // browser's speech synthesiser never clears its speaking flag.
      const until = performance.now() + 7000;
      const offerNext = () => {
        if (map !== m || request !== navigation) return;
        if (voice.busy && performance.now() < until) setTimeout(offerNext, 120);
        else mapDone(name);
      };
      setTimeout(offerNext, 3500);
    },
    helped: (who, at) => earnSticker(`${name}:${who}`, at.clone(), 1500),
    look: (at) => setTimeout(() => map === m && glance(at), 1200),
    interrupted: (since): boolean => map !== m || request !== navigation || stage.ownLook > since,
    occupied: (quietMs): boolean => performance.now() - lastTouch <= quietMs || input.busy || input.touching ||
      document.hidden || !!document.querySelector('.maps:not([hidden]), .flyout.is-open'),
    speaking: () => voice.busy,
    // The reward close up for three seconds, then back to where the child was (unless the view has moved on).
    result: (pts) => {
      if (input.touching || input.busy) return;
      const back = stage.viewGoal();
      stage.frame(pts, false, mapPpu());
      const shown = stage.viewGoal();
      const asks = viewAsks;
      setTimeout(() => {
        // Not if the child (or the map) has asked to look somewhere else since.
        const now = stage.viewGoal();
        if (map !== m || m.transitioning || input.busy || input.touching || mapFocus || viewAsks !== asks || performance.now() - lastTouch < 3000) return;
        if (now.target.distanceTo(shown.target) > 0.2 || Math.abs(now.distance - shown.distance) > 0.2) return;
        stage.easeTo(back.target, back.distance);
      }, 3200);
    },
    focus: (pts, instant) => {
      viewAsks++;
      if (instant) stage.frame(pts, true, mapPpu());
      else mapFocus = pts;
    },
    zap: (at) => {
      sfx.bonk();
      fx.burst(at, 18, '#ffe27a', 3);
      fx.puff(at);
    },
    placed: (at) => {
      sfx.snap();
      fx.ring(at, '#4fd27a', 1.4);
      fx.sparkle(at, '#4fd27a', 12, 0.8);
      if (name !== 'factory' && snapSaid < 2 && !voice.busy) {
        snapSaid++;
        voice.say('snapOk', 0);
      }
    },
  }));
  mapName = name;
  const kept = fresh ? null : readDraft<MapKept>(name);
  const compatible = kept?.state?.layout === m.layout && kept.state.phase !== 'done' && Array.isArray(kept.state.done);
  m.start(compatible ? kept.state : undefined);
  // This map's asks and thanks decoded ahead, so a character answers a tap at once.
  voice.prepare([level.intro, def.move, ...m.phrases()]);
  // The workbench's parts are not on the map: give their textures' video memory back for now.
  setTimeout(() => map === m && releaseUnused(stage.scene), 1500);
  mapScore = '';
  // Carry on where the map was left, unless the story was over (then it starts again).
  const carryOn = compatible && kept.state.done.length <= m.progress().done.length;
  if (kept && carryOn) {
    if (kept.table) restore(world, kept.table);
    m.resume(kept.state);
  }
  if (paint) {
    const display = displayBear(paint, !!shipment, m.nightAmount);
    m.scenery.add(display.root);
    if (shipment) {
      delivery.deliver(shipment);
      // Initialise the map once, then hold its story and timers during the visit.
      m.update(0);
      hud.setMapMode(name, level.title);
      showTrip(display, shipment);
    }
  }
  progress.place = name;
  saveProgress(progress);
  // Once per visit: tell them the map moves under the finger.
  if (!shipment) setTimeout(() => {
    if (map === m && request === navigation && !hud.choosingMap && !m.transitioning && !m.missionIcon && !m.score[0] && !voice.busy) voice.say(def.move, 0);
  }, 9000);
  refreshTray();
  // The first one to help close up (start asked for it); the compass shows the whole map.
  levelStart = performance.now();
  lastTouch = levelStart;
  setHint(null);
  // The camera already picked a helper. Name their task before the first gesture.
  keepPlay(true);
  if (shipment) return;
  if (sticker) m.visitSticker(sticker);
  else m.introduce();
}
/** The farm, as the debug handle and tests call it. */
const startFarm = (fresh = false) => startMap('farm', fresh);

/** A map as it was left: the story so far and the parts and wires the child put down. */
interface MapKept {
  state: MapProgress;
  table: TableKept | null;
}
type TableKept = Pick<Invention, 'parts' | 'wires'>;

/** The table as data for keeping (without the id and time a saved invention has). */
function tableKept(withMap = false): TableKept | null {
  const t = capture(world, '', withMap);
  return t ? { parts: t.parts, wires: t.wires } : withMap ? null : { parts: [], wires: [] };
}

/**
 * Every couple of seconds while playing, and when the game is put away, the
 * free-play table or the map is kept, so the next start carries on from there.
 */
let keptAt = 0;
let keptJson = '';
// Also keep the current visit in memory when storage is blocked or at quota.
const drafts = new Map<MapName | 'table', TableKept | MapKept | null>();
function readDraft<T>(key: MapName | 'table'): T | null {
  return drafts.has(key) ? drafts.get(key) as T | null : placeKept<T>(key);
}
function keepPlay(force = false) {
  const now = performance.now();
  if (!force && now - keptAt < 2000) return;
  keptAt = now;
  const kept = map && mapName ? { key: mapName, data: { state: map.progress(), table: tableKept(true) } } : level === FREE_PLAY ? { key: 'table' as const, data: tableKept() } : null;
  if (!kept) return;
  const json = kept.key + JSON.stringify(kept.data);
  if (json === keptJson) return;
  drafts.set(kept.key, kept.data);
  if (keepPlace(kept.key, kept.data)) keptJson = json;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') keepPlay(true);
});
window.addEventListener('pagehide', () => keepPlay(true));

type PowerMode = { kind: 'power'; power: PowerStudy };
type StudyRequest = PowerMode | { kind: 'try'; output: Output }
  | { kind: 'replay' | 'repair'; original: Table };
type Study = PowerMode | { kind: 'try'; output: Output; light: LightStudy }
  | { kind: 'replay'; original: Table; elapsed: number; connected: boolean; light: LightStudy }
  | { kind: 'repair'; original: Table; phase: 'choose' | 'fix' | 'done' };

function studyPhrase(mode: Study): PhraseId {
  if (mode.kind === 'power') return mode.power.phrase;
  if (mode.kind !== 'repair') return mode.light.phrase;
  return mode.phase === 'done' ? 'win' : mode.phase === 'choose' ? 'repairChoose' : 'repairFix';
}

let study: Study | undefined;
const controls = document.createElement('div');
controls.className = 'study-controls';
controls.hidden = true;
hudRoot().append(controls);

function hudRoot() {
  return document.getElementById('hud')!;
}

function showStudy(mode: Study) {
  const output = mode.kind === 'try' ? mode.output : 'ferris';
  const run = mode.kind === 'try';
  const repair = mode.kind === 'repair';
  const power = mode.kind === 'power' ? mode.power : null;
  const tip = mode.kind === 'power' ? mode.power.title : repair ? (mode.phase === 'choose' ? 'Сними один провод' : mode.phase === 'fix' ? 'Верни провод на место' : 'Схема восстановлена!')
    : mode.light.title;
  const label = power ? 'Два способа зажечь лампу' : repair ? 'Почини мою схему' : run ? 'Опыт со светом' : 'Повтор на копии';
  const mission = hudRoot().querySelector('.mission')!;
  mission.querySelector('h3')!.textContent = tip;
  mission.querySelector('p')!.textContent = label;
  mission.querySelector('img')!.src = thumb(power ? 'bulb:warm' : repair ? 'battery' : output, true);
  controls.hidden = false;
  controls.innerHTML = `<button data-study="back" aria-label="Вернуться на стол">←</button>
    ${repair ? `<button data-study="repeat" aria-label="Ещё раз">↻</button>` : `
      <button data-study="repeat" aria-label="Повторить">↻</button>
      ${power ? (['battery', 'dynamo'] as Supply[]).map(source =>
        `<button data-study="${source}" aria-label="${source === 'battery' ? 'Батарейка' : 'Динамо-машина'}"
           aria-pressed="${power.source === source}" class="${power.seen.has(source) ? 'observed' : power.seen.size ? 'suggested' : ''}">
          <img alt="" src="${thumb(source, true)}"></button>`).join('') : `
      <button data-study="ferris" aria-label="Колесо" aria-pressed="${run && output === 'ferris'}"><img alt="" src="${thumb('ferris', true)}"></button>
      <button data-study="bell" aria-label="Звонок" aria-pressed="${run && output === 'bell'}"><img alt="" src="${thumb('bell', true)}"></button>`}`}`;
  controls.onclick = e => {
    const action = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.study;
    if (!action || input.busy) return;
    if (action === 'back') startLevel(FREE_PLAY);
    else if (power && (action === 'battery' || action === 'dynamo' || action === 'repeat')) {
      const reset = action === 'repeat';
      beginStudy({ kind: 'power', power: new PowerStudy(reset ? power.source : action, reset ? undefined : power) });
    } else if (action === 'repeat') beginStudy(mode);
    else if (action === 'ferris' || action === 'bell') beginStudy({ kind: 'try', output: action });
  };
}

function beginStudy(request: StudyRequest) {
  // Changing the output preserves the child's arrangement. Repeat deliberately starts over.
  const layout = request.kind === 'try' && study?.kind === 'try' && request !== study ? tableKept() : null;
  const lampColor = request.kind === 'power' && study?.kind === 'power' && request.power.source !== study.power.source
    ? world.parts.find(p => p.kind === 'bulb')?.color : undefined;
  const mode: Study = request.kind === 'power' ? request : request.kind === 'try' ? { ...request, light: new LightStudy(request.output) }
    : request.kind === 'repair' ? { kind: 'repair', original: request.original, phase: 'choose' }
    : { kind: 'replay', original: request.original, elapsed: 0, connected: false, light: new LightStudy('replay') };
  sfx.unlock();
  startLevel(experiment, true, false);
  study = mode;
  let copy: Table;
  if (mode.kind === 'power') {
    copy = powerTable(mode.power.source, stage.portrait);
    if (lampColor) copy.parts[1].color = lampColor;
  } else if (mode.kind === 'try') {
    copy = lightTable(mode.output, stage.portrait);
    if (layout && layout.parts.length === copy.parts.length) {
      copy.parts.forEach((part, i) => {
        part.x = layout.parts[i].x;
        part.z = layout.parts[i].z;
      });
    }
  } else if (mode.kind === 'replay') {
    const lamp = mode.original.parts.findIndex(p => p.kind === 'bulb');
    const index = mode.original.wires.findIndex(w => w.a[0] === lamp || w.b[0] === lamp);
    copy = {
      parts: mode.original.parts.map(p => p.kind === 'lightSensor' ? { ...p, closed: false } : p),
      wires: mode.original.wires.filter((_, i) => i !== index),
    };
    input.enabled = false;
  } else {
    copy = mode.original;
  }
  restore(world, copy);
  for (const p of world.parts) p.locked = true;
  input.allowWiring = mode.kind === 'repair';
  document.body.classList.add('in-study');
  showStudy(mode);
  if (mode.kind !== 'repair') {
    stage.setNight(true);
    applyNight(true);
    hud.setNight(true);
  }
  frameParts(true);
  voice.prepare(mode.kind === 'power' ? ['tapSwitch', 'crank', 'win', 'battery', 'dynamo'] : mode.kind === 'repair' ? ['repairChoose', 'repairFix', 'win']
    : ['studyPredict', 'studyStop', 'studyBell', 'studyLight', 'lightTip']);
  // Replay describes a real effect only after the wheel starts.
  if (mode.kind !== 'replay') voice.say(studyPhrase(mode), 0);
}

function updateStudy(mode: Study, dt: number) {
  if (mode.kind === 'power') {
    const { power } = mode;
    const [source, lamp] = world.parts;
    const title = power.title;
    if (power.step(dt, isActive(lamp), source instanceof Dynamo && source.volts < 0.1)) {
      showStudy(mode);
      const both = power.seen.size === 2;
      if (both) fx.sparkle(lamp.root.position, C.teal, 12, 0.9);
      voice.say(both ? 'win' : power.source === 'battery' ? 'dynamo' : 'battery', 0);
    } else if (title !== power.title) hudRoot().querySelector('.mission h3')!.textContent = power.title;
    return;
  }
  if (mode.kind === 'replay') {
    mode.elapsed += dt;
    if (!mode.connected && mode.elapsed >= 1.5) {
      mode.connected = true;
      const lamp = mode.original.parts.findIndex(p => p.kind === 'bulb');
      const link = mode.original.wires.find(w => w.a[0] === lamp || w.b[0] === lamp)!;
      restoreWire(world, link, world.parts);
    }
  }
  if (mode.kind !== 'repair') {
    const lamp = world.parts.find(p => p.kind === 'bulb')!;
    const sensor = world.parts.find(p => p.kind === 'lightSensor')!;
    const output = world.parts.find(p => p.kind === 'ferris' || p.kind === 'bell')!;
    const moving = isActive(output) && (!(output instanceof FerrisWheel) || Math.abs(output.spin) > 0.12);
    const lit = isActive(lamp) && (mode.kind === 'replay' || world.parts[1].closed);
    const before = mode.light.title;
    const line = mode.light.step(dt, lit, sensor.closed && moving, !voice.busy && !input.busy);
    if (mode.light.title !== before) {
      hudRoot().querySelector('.mission h3')!.textContent = mode.light.title;
      if (mode.light.needsLight) voice.stop();
    }
    if (line) voice.say(line, 0);
    else if (mode.kind === 'replay' && mode.light.needsLight && mode.elapsed >= 4 && !input.enabled) {
      // A custom saved layout can put the lamp too far away. Let the child fix the copy.
      input.enabled = true;
      voice.say('lightTip', 0);
    }
  } else if (mode.phase === 'fix' && world.wires.length === mode.original.wires.length) {
    const now = tableKept();
    if (now && sameLinks(now, mode.original)) {
      mode.phase = 'done';
      setHint(null);
      sfx.win();
      hud.celebrate();
      voice.say('win', 0);
      showStudy(mode);
    }
  }
}

function studyHint(mode: Study): Hint | null {
  if (mode.kind === 'power') {
    const [source, lamp, lever] = world.parts;
    if (mode.power.seen.has(mode.power.source) || isActive(lamp)) return null;
    return source instanceof Dynamo
      ? { type: 'tap', part: source, local: source.knobPoint(), phrase: 'crank' }
      : { type: 'tap', part: lever, phrase: 'tapSwitch' };
  }
  if (mode.kind !== 'repair' && mode.light.needsLight && input.enabled) {
    const lamp = world.parts.find(p => p.kind === 'bulb')!;
    const sensor = world.parts.find(p => p.kind === 'lightSensor')!;
    const to = sensorTarget(world, lamp, sensor);
    return { type: 'drag', kind: sensor.kind, part: sensor, to, phrase: 'lightTip' };
  }
  if (mode.kind === 'try' && !mode.light.used) {
    const part = world.parts.find(p => p.kind === 'switch');
    if (part) return { type: 'tap', part, phrase: 'tapSwitch' };
  }
  if (mode.kind === 'repair' && mode.phase === 'choose') {
    const wire = world.wires.find(w => !w.fixed);
    if (wire) return { type: 'tapWire', wire, at: null, u: clearSpot(world, wire), problem: null, phrase: 'repairChoose' };
  }
  if (mode.kind === 'repair' && mode.phase === 'fix') {
    const hint = repairHint(world, mode.original);
    if (hint?.type === 'tapWire') hint.u = clearSpot(world, hint.wire);
    return hint;
  }
  return null;
}

function replaceTable(next: TableKept | null) {
  const before = level === FREE_PLAY && !map ? tableKept() : readDraft<TableKept>('table');
  startLevel(FREE_PLAY, false, !next, next);
  if (before) hud.offerUndo(() => startLevel(FREE_PLAY, false, false, before));
}

function changeScene() {
  firstFanOffer = false;
  hud.showNext(false);
  closeTrip();
  if (study) {
    study = undefined;
    controls.hidden = true;
    controls.onclick = null;
    document.body.classList.remove('in-study');
    input.enabled = true;
    input.allowWiring = true;
    stage.setNight(progress.night);
    applyNight(progress.night);
    hud.setNight(progress.night);
  }
  hud.offerUndo();
  keepPlay(true);
  sceneId++;
  keptJson = '';
  voice.stop();
  const removed = stage.world.children.filter(o => o !== posts.root);
  leaveMap();
  world.clear();
  releaseScene(removed, stage.scene);
}

function startLevel(l: Level, instant = false, speak = true, replacement?: TableKept | null) {
  navigation++;
  hud.hideMapDone();
  changeScene();
  const draft = l === FREE_PLAY ? (replacement === undefined ? readDraft<TableKept>('table') : replacement) : null;
  // The lab table uses no map's painted kit.
  forgetKits([]);
  if (progress.place !== 'lab') {
    progress.place = 'lab';
    saveProgress(progress);
  }
  level = l;
  won = false;
  goalHeld = 0;
  hintShownOnce = false;
  hud.setLevel(l, progress.done);
  if (draft && Array.isArray(draft.parts)) restore(world, draft);
  else l.parts.forEach((p, i) => {
    // Layouts are drawn for landscape; on a tall screen lay them top-to-bottom.
    const [x, z] = stage.portrait && !l.fixed ? [p.fz * 5.5, p.fx * 6.5] : [p.fx * 6.5, p.fz * 4.4];
    const part = world.addPart(p.kind, x, z, { locked: l !== FREE_PLAY && !l.sandbox, closed: p.closed, appear: false });
    if (p.aim !== undefined && 'aim' in part) (part as { aim: number }).aim = p.aim;
    if (p.side !== undefined && 'side' in part) (part as { side: number }).side = p.side;
    part.appear(0.12 + i * 0.14);
  });
  refreshTray();
  frameParts(instant);
  levelStart = performance.now();
  lastTouch = levelStart;
  setHint(null);
  if (level === FREE_PLAY) keepPlay(true);
  if (speak) voice.say(l.intro, 0);
}

function starterPair() {
  return level === FREE_PLAY && !map && !progress.done.has('bulb') && world.parts.length === 2
    && world.parts.some(p => p.kind === 'battery') && world.parts.some(p => p.kind === 'bulb');
}

function win() {
  const owner = sceneId;
  won = true;
  progress.done.add(level.id);
  saveProgress(progress);
  // A machine got working is his: its picture on the card, a sticker, and kept in "My inventions".
  if (level.machine) {
    const pic = tablePicture();
    keepMachinePicture(level.id, pic);
    const inv = capture(world, pic);
    if (inv) saveInvention({ ...inv, machine: level.id });
    const mid = world.parts.reduce((s, p) => s.add(p.root.position), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, world.parts.length));
    earnSticker(`machine:${level.id}`, mid.setY(1.5), 1500);
  }
  setHint(null);
  sfx.win();
  voice.say(level.winPhrase, 0);
  setTimeout(() => {
    if (owner !== sceneId) return;
    hud.celebrate();
    world.parts.forEach((p, i) => p.hop(0.15 * i));
  }, 500);
  setTimeout(() => {
    if (owner !== sceneId) return;
    hud.setLevel(level, progress.done);
    refreshTray();
  }, 1300);
  setTimeout(() => {
    if (owner === sceneId && won && level !== FREE_PLAY) {
      hud.showNext(true);
      setTimeout(() => owner === sceneId && won && voice.say('next', 20000), 1800);
    }
  }, 1700);
}

function focusPuzzle(h: Hint | null) {
  // Show the whole station first. When the hand points at a small tile,
  // move in once, keeping both posts visible and respecting manual zoom.
  if (mapName === 'factory' && h?.type === 'tap' && (h.phrase === 'turnTile' || h.phrase === 'turnPipe') &&
      stage.ownLook < levelStart && !input.touching && !input.busy) {
    const part = h.part;
    const center = part.root.position;
    const scale = part.root.scale.x;
    if (stage.pixelsPerUnit(center) * scale < 43) {
      const margin = ((part.kind === 'wireBox' ? 1 : 1.5) + 0.85) * scale;
      mapFocus = [center.clone().add(new THREE.Vector3(-margin, 0, -margin)),
        center.clone().add(new THREE.Vector3(margin, 0, margin))];
      return true;
    }
  }
  return false;
}

function setHint(h: Hint | null) {
  const key = hintKey(h);
  if (key === currentKey) return;
  if (currentHint?.type === 'tapWire') currentHint.wire.alert = false;
  currentKey = key;
  currentHint = h;
  if (h?.type === 'tapWire' && h.problem) h.wire.alert = true;
  Wire.focus = h?.type === 'tapWire' ? h.wire : null;
  hud.setHint(h);
  // On a map the hand may point somewhere off screen: bring that into view (a hand off screen helps nobody).
  const pts = map ? hintPoints(h) : [];
  if (focusPuzzle(h)) return;
  if (stage.ownLook > levelStart && performance.now() - stage.ownLook < 40000) return;
  if (map && h?.type === 'connect' && !input.touching && !input.busy) {
    const pins = [h.from, h.to].flatMap(t => t.part.terminals
      .filter(other => other.polarity === t.polarity || t.part.terminals.length === 2)
      .map(other => other.attachPoint()));
    const crowded = [h.from, h.to].some(t => {
      const a = stage.project(t.attachPoint());
      return t.part.terminals.some(other => {
        if (other === t) return false;
        const b = stage.project(other.attachPoint());
        return Math.hypot(a.x - b.x, a.y - b.y) < 32;
      });
    });
    if (crowded || pts.some(p => !stage.inView(p, 18))) {
      // Keep both ends of the gesture in the same view, including the return posts.
      mapFocus = pins.flatMap(p => [p.clone().add(new THREE.Vector3(-0.7, 0, -1)), p.clone().add(new THREE.Vector3(0.7, 0, 1))]);
      return;
    }
  }
  if (map instanceof FactoryMap && h?.type === 'tap' && h.part.kind === 'reverser') {
    const controls = map.driveView(h.part);
    if (controls) {
      mapFocus = controls;
      return;
    }
  }
  if (pts.length && pts.some((p) => !stage.inView(p))) mapFocus = pts.flatMap((p) => [p.clone().add(new THREE.Vector3(-2.5, 0, -2.5)), p.clone().add(new THREE.Vector3(2.5, 0, 2.5))]);
}

/** The places on the table a hint points at. */
function hintPoints(h: Hint | null): THREE.Vector3[] {
  if (!h) return [];
  switch (h.type) {
    case 'drag':
      return [h.to.clone(), ...(h.part ? [h.part.root.position.clone()] : [])];
    case 'connect':
      return [h.from.attachPoint(), h.to.attachPoint()];
    case 'tap':
      return [h.local ? h.part.root.localToWorld(h.local.clone()) : h.part.root.position.clone()];
    case 'weak':
      return [h.part.root.position.clone()];
    case 'tapWire':
      return [h.wire.pointAt(h.u)];
  }
}

/** The wire a hint asks to remove, so a tap near it takes that one. */
function hintedWire() {
  return currentHint?.type === 'tapWire' ? currentHint.wire : null;
}

// ───────── World reactions ─────────

const tmp = new THREE.Vector3();
world.on((e) => {
  switch (e.type) {
    case 'pickup':
      sfx.pickup();
      break;
    case 'drop':
      sfx.drop();
      if (map) {
        // On a map a part goes only onto a ring that wants it; else back into the drawer.
        if (!map.place(e.part)) backToDrawer(e.part);
      } else if (fitGear(e.part, world.parts) || fitPipe(e.part, world.parts)) world.markDirty();
      break;
    case 'wireStart':
      sfx.wireStart();
      break;
    case 'wireCancel':
      sfx.unsnap();
      break;
    case 'wireAdded':
      sfx.snap();
      // The clips holding a laid cable click on one by one.
      for (let i = 0; i < e.wire.clipCount; i++) setTimeout(() => sfx.clipOn(), 120 + i * 80);
      if (e.wire.b) fx.burst(e.wire.b.attachPoint(tmp).clone(), 16);
      break;
    case 'wireRemoved':
      if (study?.kind === 'repair' && study.phase === 'choose') {
        study.phase = 'fix';
        setHint(null);
        showStudy(study);
        voice.say('repairFix', 0);
      }
      sfx.unsnap();
      break;
    case 'partAdded':
    case 'partRemoved':
      refreshTray();
      if (e.type === 'partRemoved') sfx.pop();
      break;
    case 'switch':
      if (map instanceof FactoryMap && (stage.ownLook < levelStart || performance.now() - stage.ownLook >= 40000)) {
        const ride = map.rideView(e.part);
        if (ride && !input.touching && !hud.choosingMap) {
          mapFocus = null;
          stage.frame(ride, false, mapPpu());
        }
      }
      if (study?.kind === 'try' && e.part.kind === 'switch') {
        study.light.used = true;
        hudRoot().querySelector('.mission h3')!.textContent = study.light.title;
        setHint(null);
        voice.stop();
      }
      if (e.part.kind === 'button') sfx.press(e.part.closed);
      else if (e.part.kind !== 'xylophone' && e.part.kind !== 'drum') sfx.click();
      break;
    case 'activated': {
      // A ring of light and a few rising motes: "it's alive".
      const at = e.part.root.position;
      // (Not on a map while a hint leads somewhere: the view would bounce between the two.)
      if (!map || !currentHint) glance(at);
      const c = e.part.kind === 'bulb' || e.part.kind === 'led' ? LIGHT[e.part.color].hex : C.teal;
      fx.ring(at, c, e.part.radius * 1.6);
      e.part.bump(0.18);
      fx.sparkle(at, c, 10, e.part.radius * 0.7);
      if (e.part.kind === 'bulb' || e.part.kind === 'led') sfx.ting();
      if (['fan', 'floorFan', 'pcFan', 'windmill', 'carousel', 'marbleRun', 'waterMill', 'conveyor'].includes(e.part.kind)) sfx.whir();
      // The first time a music box plays, tell how to change the song.
      if (e.part.kind === 'musicbox' && !songHintSaid) {
        songHintSaid = true;
        setTimeout(() => voice.say('tapSong', 0), 4000);
      }
      break;
    }
    case 'short':
      if (e.on) {
        sfx.alarm();
        for (const p of world.parts) if (p.state.shorted) p.shake();
      }
      break;
  }
});

// ───────── Hints ─────────

let hintTimer = 0;
/** `?quickhints`: hints come up at once (for the finger-driven play-throughs in tests). */
const QUICK_HINTS = new URLSearchParams(location.search).has('quickhints');
/** When the voice was last heard talking (hints wait for a pause). */
let voiceBusyAt = 0;
function updateHint(dt: number) {
  hintTimer -= dt;
  if (hintTimer > 0) return;
  hintTimer = 0.25;
  // Free play is the child's own experiment: nudge later than in missions.
  const free = level === FREE_PLAY || !!level.sandbox;
  // In a task, a problem's culprit is never a wire its plan wants while another would do.
  if (loadingMap === navigation || hud.choosingMap || (study?.kind === 'replay' && !input.enabled) || hud.findingItem) return setHint(null);
  // A repair restores the saved connections, including unfinished inventions.
  // Don't mark a protected original wire as an error the child must remove.
  const problem = study ? null : problemHint(world, map || free ? undefined : plannedWires(world, level));
  if (problem) return setHint(problem);
  if (won) return setHint(null);
  const idle = performance.now() - lastTouch;
  const starter = starterPair();
  const wait = QUICK_HINTS ? 300 : mapName === 'factory' ? 2300 : map ? 4000 : starter ? (world.wires.length ? 3000 : 4000)
    : free ? (hintShownOnce ? 9000 : 4000) : hintShownOnce ? 6000 : 1600;
  const raw = study ? studyHint(study) : map ? map.hint(trayLeft) : starter && !world.wires.length ? levelHint(world, LEVELS[0], trayLeft)
    : free ? sandboxHint(world) : levelHint(world, level, trayLeft);
  // Never ask for a wire the posts can't take (shaped sockets join only their own shape).
  const h = raw?.type === 'connect' && !fits(raw.from, raw.to) ? null : raw;
  if (!h) return setHint(null);
  // Keep showing a hint that is already up; new ones wait for the child to pause.
  if (currentHint && hintKey(currentHint) === hintKey(h)) return;
  if ((idle > wait || (h.type === 'tap' && h.both?.held.some(Boolean))) && performance.now() - levelStart > 1200) {
    hintShownOnce = true;
    setHint(h);
  } else setHint(null);
}

function hintVisible() {
  if (!currentHint || loadingMap === navigation || hud.choosingMap) return false;
  const held = currentHint.type === 'tap' && currentHint.both?.held.some(Boolean);
  if (input.busy && !held) return false;
  if (map && (mapFocus || map.transitioning || !stage.settled || map.attention || hintPoints(currentHint).some(p => !stage.inView(p, 8)))) return false;
  return !!held || isProblem(currentHint) || performance.now() - lastTouch > 1200;
}

// ───────── Part sounds ─────────

let songHintSaid = false;
let testerTipSaid = false;
let magnetSaid = false;
function playPartSound(snd: PartSound, from?: Part) {
  switch (snd.kind) {
    case 'xylophone':
      sfx.xylophone(snd.note);
      break;
    case 'drum':
      sfx.drum();
      break;
    case 'noPower':
      sfx.noPower();
      voice.say('needPower', 10000);
      break;
    case 'song':
      sfx.pop();
      break;
    case 'honk':
      sfx.honk();
      break;
    case 'lap':
      sfx.lap();
      break;
    case 'tick':
      sfx.tick();
      break;
    case 'ding':
      sfx.lap();
      break;
    case 'clank':
      sfx.clank();
      break;
    case 'liftTop':
      // "Swap the wires" is the farm lift's lesson; the factory's hoist goes back on its lever.
      if (!liftSaid && !troubled() && mapName !== 'factory') {
        liftSaid = true;
        setTimeout(() => voice.say('liftSwap', 0), 900);
      }
      break;
    case 'craneHold':
      if (!craneSaid) {
        craneSaid = true;
        voice.say('craneHold', 0);
      }
      break;
    case 'piano':
      sfx.piano(snd.note);
      break;
    case 'tuba':
      sfx.tuba(snd.note);
      break;
    case 'bell':
      sfx.bellTap(snd.note);
      break;
    case 'shake':
      sfx.shake();
      break;
    case 'marble':
      sfx.marble();
      break;
    case 'stamp':
      sfx.stamp();
      break;
    case 'paint':
      sfx.paint();
      break;
    case 'launch':
      sfx.launch();
      break;
    case 'bonk':
      sfx.bonk();
      break;
    case 'clack':
      sfx.clack();
      if (from instanceof Magnet && !magnetSaid && !troubled()) {
        magnetSaid = true;
        setTimeout(() => voice.say('magnetTip', 0), 600);
      }
      break;
    case 'gong':
      sfx.gong();
      break;
    case 'burst':
      sfx.burst();
      break;
    case 'pins':
      sfx.pins();
      break;
    case 'whistle':
      sfx.whistle();
      break;
    case 'volts': {
      const v = Math.round(Math.abs(snd.v));
      if (snd.v < -0.5) voice.say('testerBack', 0);
      else if (v > 12) voice.say('vMany', 0);
      else voice.say(`v${v}` as PhraseId, 0);
      if (!testerTipSaid && Math.abs(snd.v) < 0.1) {
        testerTipSaid = true;
        setTimeout(() => voice.say('testerTip', 0), 1800);
      }
      break;
    }
    case 'missed':
      if (!aimSaid && !troubled()) {
        aimSaid = true;
        voice.say('aimTip', 0);
      }
      break;
    case 'craneDone':
      sfx.win();
      voice.say('craneDone', 0);
      if (from) {
        const p = stage.project(from.root.localToWorld(new THREE.Vector3(0, 1.5, 0)));
        hud.burst(p.x, p.y, 60);
      }
      break;
  }
}
let liftSaid = false;
let aimSaid = false;
let craneSaid = false;

// The band: every instrument moves on the notes the conductor gives it.
const BAND_PARTS: Record<BandVoice, (p: Part) => ((note: number) => void) | null> = {
  drum: (p) => (p instanceof Drum ? () => p.thump() : null),
  piano: (p) => (p instanceof Piano ? (n) => p.cue(n) : null),
  tuba: (p) => (p instanceof Tuba ? (n) => p.cue(n) : null),
  maracas: (p) => (p instanceof Maracas ? (n) => p.cue(n) : null),
  bells: (p) => (p instanceof Bells ? (n) => p.cue(n) : null),
};
sfx.onBand = (who, note) => {
  for (const p of world.parts) if (isActive(p)) BAND_PARTS[who](p)?.(note);
};
/** The song the band follows when no music box plays: the last one chosen. */
let bandSong = 0;
let bandTipSaid = false;
let bandAlone = 0;
/** Once one instrument plays by itself for a while, suggest joining more (only where the drawers have more: not on a map's lullaby). */
function watchBand(dt: number, players: number) {
  bandAlone = players === 1 && !troubled() && !map && (level === FREE_PLAY || !!level.sandbox) ? bandAlone + dt : 0;
  if (bandAlone > 8 && !bandTipSaid) {
    bandTipSaid = true;
    voice.say('bandTip', 0);
  }
}

/** A pinwheel left without wind: say where it should go, once. */
let pinwheelSaid = false;
function watchPinwheels() {
  if (pinwheelSaid || troubled()) return;
  if (world.parts.some((p) => p instanceof Pinwheel && p.calm > 7)) {
    pinwheelSaid = true;
    voice.say('pinwheelTip', 0);
  }
}

/** A running belt that no ball has reached while a launcher shoots: say where it goes, once. */
let beltSaid = false;
function watchBelts() {
  if (beltSaid || troubled()) return;
  const launching = world.parts.some((p) => p instanceof Launcher && p.powered);
  if (launching && world.parts.some((p) => p instanceof Belt && !p.carried && p.running > 8)) {
    beltSaid = true;
    voice.say('beltTip', 0);
  }
}

/** Free play: a chain the child built works by itself — cheer (not too often). */
let chainHeld = 0;
let chainWas = false;
let chainCheerAt = -1e9;
function watchChains(dt: number) {
  if (!map && !album.has('chain') && chainWorks(world)) {
    const lit = world.parts.find((p) => p.triggered === 'world') ?? world.parts[0];
    if (lit) earnSticker('chain', lit.root.localToWorld(new THREE.Vector3(0, 1, 0)));
  }
  if (level !== FREE_PLAY) return;
  const on = chainWorks(world) && !troubled();
  chainHeld = on ? chainHeld + dt : 0;
  if (chainHeld > 0.6 && !chainWas && performance.now() - chainCheerAt > 30000) {
    chainWas = true;
    chainCheerAt = performance.now();
    sfx.star();
    voice.say('chainWow', 0);
    const lit = world.parts.find((p) => p.kind !== 'launcher' && p.kind !== 'laser' && isActive(p));
    if (lit) {
      const s = stage.project(lit.root.localToWorld(new THREE.Vector3(0, 1.2, 0)));
      hud.burst(s.x, s.y, 40);
    }
  }
  if (!on) chainWas = false;
}

/** A shorted battery spits sparks at its posts and smokes. */
let shortSparks = 0;
let shortSmoke = 0;
function watchShorts(dt: number) {
  const ids = world.result?.shorted;
  if (!ids?.size) return;
  shortSparks -= dt;
  shortSmoke -= dt;
  for (const p of world.parts) {
    if (![...ids].some((id) => id === p.id || id.startsWith(p.id + '#'))) continue;
    if (shortSparks <= 0) for (const t of p.terminals.slice(0, 2)) fx.burst(t.attachPoint(new THREE.Vector3()), 5, '#ffb84a', 1.8);
    if (shortSmoke <= 0) fx.puff(p.root.position.clone().setY(0.9));
  }
  if (shortSparks <= 0) shortSparks = 0.14;
  if (shortSmoke <= 0) shortSmoke = 0.3;
}

/** Something is wrong on the table: cheers wait until it is fixed. */
function troubled() {
  return (world.result?.shorted.size ?? 0) > 0 || isProblem(currentHint);
}

let heliTipSaid = false;
let heliFlySaid = false;
const airborne = new Map<Helicopter, number>();
function watchHelicopters(dt: number) {
  for (const p of world.parts) {
    if (!(p instanceof Helicopter)) continue;
    // Cheer only for a real, steady flight with nothing wrong on the table.
    const t = p.flying && !troubled() ? (airborne.get(p) ?? 0) + dt : 0;
    airborne.set(p, t);
    if (t > 1.2 && !heliFlySaid) {
      heliFlySaid = true;
      voice.say('heliFly', 0);
    }
    // Spinning but stuck on the pad for a while: suggest more power, once.
    if (p.grounded > 3 && !heliTipSaid && !p.flying && !troubled()) {
      heliTipSaid = true;
      voice.say('heliMore', 0);
    }
  }
}

/** A powered traffic light next to a race track stops its car on red. */
let trafficSaid = false;
function linkTraffic() {
  const lights = world.parts.filter((p): p is TrafficLight => p instanceof TrafficLight);
  for (const p of world.parts) {
    if (!(p instanceof RaceTrack)) continue;
    const near = lights.filter((l) => l.root.position.distanceTo(p.root.position) < p.radius + l.radius + 2.5);
    p.redLight = near.some((l) => l.powered) && near.filter((l) => l.powered).every((l) => l.stopsTraffic);
    if (p.waiting && !trafficSaid) {
      trafficSaid = true;
      voice.say('trafficCar', 0);
    }
  }
}

/** The bin shows while a part that may be thrown away is carried. */
let trashSaid = false;
let carriedFor = 0;
function watchCarry(dt: number) {
  const part = input.carried;
  const show = !!part && !part.locked;
  hud.showTrash(show);
  carriedFor = show ? carriedFor + dt : 0;
  // The first long carry of the session: tell where the bin is.
  if (carriedFor > 2.5 && !trashSaid) {
    trashSaid = true;
    voice.say('trash', 0);
  }
}

// ───────── Main loop ─────────

let last = performance.now();
function frame(now: number) {
  const realDt = Math.min(0.5, (now - last) / 1000);
  const slow = study?.kind === 'replay' && study.elapsed < 3.5;
  const dt = Math.min(0.05, realDt * (slow ? 0.3 : 1));
  last = now;
  stage.update(dt);
  stage.busy = input.busy;
  if (trip) {
    sfx.watch();
    advanceTrip(Math.min(realDt, 0.1));
    fx.update(dt);
    stage.render();
    requestAnimationFrame(frame);
    return;
  }
  if (map) {
    map.carrying = input.carried?.kind ?? null;
    map.update(dt);
    // The camera moves on to the next animal once the finger is off the table.
    if (mapFocus && performance.now() - lastTouch > 1200 && !input.busy && !input.touching) {
      stage.frame(mapFocus, false, mapPpu());
      mapFocus = null;
    }
    // The hand drifted off screen (the view moved after it appeared) and the child has
    // left the table alone a while: bring it back into view — once for each hint, and again
    // if something has taken the view away since (a result shown, then the view going back).
    // A child who is looking round the map themself is left to it: only a long rest from the table brings the hand back.
    const exploring = stage.ownLook > hintLookAt && performance.now() - lastTouch < 40000;
    const again = hintLook === currentKey && performance.now() - hintLookAt > 8000;
    if (!mapFocus && currentHint && !exploring && (hintLook !== currentKey || again) && performance.now() - lastTouch > 5000 && !input.busy) {
      const pts = hintPoints(currentHint);
      if (pts.some((p) => !stage.inView(p))) {
        hintLook = currentKey;
        hintLookAt = performance.now();
        mapFocus = pts.flatMap((p) => [p.clone().add(new THREE.Vector3(-2.5, 0, -2.5)), p.clone().add(new THREE.Vector3(2.5, 0, 2.5))]);
      }
    }
    const night = map.nightAmount > 0.5;
    if (night !== Part.night) applyNight(night);
    fx.night = night;
    const [n, of] = map.score;
    const score = n >= of ? 'Всё сделано! ★' : `Помощь: ${n} из ${of}`;
    const task = map instanceof FactoryMap && !isProblem(currentHint) ? map.stationAction : '';
    const icon = map.missionIcon;
    const title = task || map.attentionLabel || level.title;
    const label = title + score + icon;
    if (label !== mapScore) {
      mapScore = label;
      hud.setMapMode(mapName!, title, title !== level.title ? `${level.title} · ${score}` : score, icon ? thumb(icon, true) : '');
    }
  }
  if (study) updateStudy(study, Math.min(0.1, realDt));
  world.update(dt);
  // The factory hall's background sound (none elsewhere).
  sfx.setHall(map instanceof FactoryMap ? map.hallSound : 0);

  if (firstFanOffer && (world.parts.length !== 2 || !LEVELS[0].goal(world))) {
    firstFanOffer = false;
    hud.showNext(false);
  }
  if (level === FREE_PLAY && !map && !progress.done.has('bulb')) {
    goalHeld = LEVELS[0].goal(world) ? goalHeld + realDt : 0;
    if (goalHeld > 0.5) {
      if (starterPair() && !progress.done.has('fan')) {
        firstFanOffer = true;
        hud.showNext(true, 'fan');
        const owner = sceneId;
        setTimeout(() => {
          if (owner === sceneId && firstFanOffer && !voice.busy && !hud.choosingMap && navigation !== loadingMap) voice.say('next', 0);
        }, 3000);
      }
      progress.done.add('bulb');
      saveProgress(progress);
      hud.setLevel(level, progress.done);
    }
  }
  if (!study && !won && level !== FREE_PLAY) {
    // Real time, not the frame-capped dt: on a busy device a lit LED still counts after half a second.
    goalHeld = level.goal(world) ? goalHeld + realDt : 0;
    if (goalHeld > 0.5) win();
  }

  updateHint(dt);
  const vis = hintVisible();
  const attention = map?.attention;
  const point = attention && loadingMap !== navigation && !hud.choosingMap && !input.busy && !input.touching && stage.settled ? stage.project(attention) : null;
  hud.updateHints(dt, vis && !point, point);
  hud.updateTag(input.carried);
  // A hint speaks only once the voice has been quiet a moment: it must not cut
  // off an animal still telling what it needs (or any other phrase).
  if (voice.busy) voiceBusyAt = performance.now();
  if (vis && !point && currentHint && spokenKey !== currentKey && performance.now() - voiceBusyAt > 700) {
    spokenKey = currentKey;
    if (currentHint.phrase !== 'repairChoose') voice.say(currentHint.phrase, 9000);
  }

  let fan = 0;
  let buzz = false;
  let music = false;
  let song = 0;
  let engine = 0;
  let siren = false;
  let water = 0;
  const band = { melody: false, drum: false, piano: false, tuba: false, maracas: false, bells: false };
  blowWind(world.parts);
  interact(world.parts, dt);
  turnGears(world.parts);
  runPipes(world.parts);
  for (const p of world.parts) {
    for (const snd of p.sounds.splice(0)) playPartSound(snd, p);
    for (const e of p.effects.splice(0)) {
      if (e.kind === 'sparks') fx.burst(e.at, e.n ?? 12, e.color);
      else if (e.kind === 'dust') fx.dust(e.at, e.radius);
      else if (e.kind === 'trail') fx.trail(e.at, e.color);
      else fx.exhaust(e.at, e.dir);
    }
    if (p.kind === 'fan' || p.kind === 'floorFan') fan += Math.abs(p.state.level);
    if (p.kind === 'pcFan') fan += Math.abs(p.state.level) * 0.5;
    if (p.kind === 'marbleRun' || p.kind === 'conveyor') fan += Math.abs(p.state.level) * 0.3;
    if (p instanceof WaterMill) {
      water += p.pour * 8;
      fan += Math.abs(p.state.level) * 0.25;
    }
    if (p.kind === 'windmill' || p.kind === 'carousel' || p.kind === 'disco') fan += Math.abs(p.state.level) * 0.4;
    if (p instanceof Helicopter) fan += p.rotorSpeed * 0.8;
    if (p instanceof Dynamo) fan += Math.min(1, Math.abs(p.omega) / 10) * 0.5;
    if (p instanceof RaceTrack) engine = Math.max(engine, p.carSpeed);
    if (p instanceof FireTruck && p.powered && p.siren > 0) siren = true;
    if (isActive(p)) {
      if (p instanceof Drum) band.drum = true;
      if (p instanceof Piano) band.piano = true;
      if (p instanceof Tuba) band.tuba = true;
      if (p instanceof Maracas) band.maracas = true;
      if (p instanceof Bells) band.bells = true;
    }
    if (p.kind === 'buzzer' && isActive(p)) buzz = true;
    if (p instanceof MusicBox && isActive(p) && !music) {
      music = true;
      song = p.song;
      bandSong = p.song;
    }
  }
  band.melody = music;
  const players = Object.values(band).filter(Boolean).length;
  sfx.watch();
  sfx.setFan(fan);
  sfx.tickBand(band, music ? song : bandSong);
  sfx.setWater(water);
  sfx.tickBell(world.parts.some((p) => p.kind === 'bell' && isActive(p)));
  watchBand(dt, players);
  watchPinwheels();
  sfx.setEngine(engine);
  sfx.setSiren(siren);
  watchHelicopters(dt);
  linkTraffic();
  watchCarry(dt);
  buzzerRefresh -= dt;
  // A buzzer that keeps going is tiring: after a few seconds it beeps now and then, quietly.
  buzzerFor = buzz ? buzzerFor + dt : 0;
  const soft = buzzerFor > 6;
  if (buzz !== buzzerOn || soft !== buzzerSoft || (buzz && buzzerRefresh <= 0)) {
    buzzerOn = buzz;
    buzzerSoft = soft;
    buzzerRefresh = 5;
    sfx.setBuzzer(buzz, soft);
  }

  watchShorts(dt);
  if (!study) {
    watchChains(dt);
    watchStickers(dt);
  }
  keepPlay();
  watchBelts();
  if (!map) fx.night = Part.night;
  fx.shine(world.parts.flatMap((p) => p.glowLight() ?? []));
  fx.resize(stage.renderer.domElement.height, stage.camera.fov);
  fx.update(dt);
  hud.updateFx(dt);
  posts.update(world.parts);
  stage.render();
  perf.tick(now);
  requestAnimationFrame(frame);
}

// Free play is the main mode; missions wait in the drop-down. Play carries on
// where it was left: on a map, or with the table as the child left it.
if (progress.place === 'farm' || progress.place === 'city' || progress.place === 'factory') await startMap(progress.place);
else startLevel(FREE_PLAY, true, false);
voice.stop();
requestAnimationFrame((t) => {
  last = t;
  frame(t);
  setLoad(1);
  setTimeout(() => document.getElementById('loader')!.classList.add('is-done'), 350);
});

// Offline: the published game saves itself on the device (see scripts/sw-template.js).
// Not in dev, and not in the claude.ai preview build, which cannot host a worker.
if (import.meta.env.PROD && !import.meta.env.VITE_MODELS_AS_JS) {
  monitorOffline(hudRoot().querySelector('.offline-status')!);
}

// Debug/test handle (used by the Playwright smoke tests).
(window as unknown as { __game: unknown }).__game = {
  world,
  stage,
  sfx,
  startFarm,
  startMap,
  album,
  shelf,
  /** The open map (the farm or the city), under its old name too. */
  get farm() {
    return map;
  },
  get map() {
    return map;
  },
  get won() {
    return won;
  },
  startLevel,
  LEVELS,
  MACHINES,
  FREE_PLAY,
  input,
  hud,
  voice,
  hints: { problemHint, sandboxHint, levelHint, plannedWires },
  /** Why the view is where it is (for tests chasing a hint off screen). */
  get viewDebug() {
    return { mapFocus: !!mapFocus, hintLook, currentKey, sinceTouch: Math.round(performance.now() - lastTouch), viewAsks, busy: input.busy };
  },
  /** The hint on screen now (the hand), for tests that follow it with a real finger. */
  get hint() {
    return hintVisible() ? currentHint : null;
  },
  GROUPS,
  /** Run the table (wind, light, balls, circuits) n steps of 50 ms without drawing — for tests. */
  step(n: number) {
    for (let i = 0; i < n; i++) {
      blowWind(world.parts);
      interact(world.parts, 0.05);
      turnGears(world.parts);
      runPipes(world.parts);
      world.update(0.05);
      for (const p of world.parts) {
        p.sounds.length = 0;
        p.effects.length = 0;
      }
    }
  },
  levelGoal: () => level.goal(world),
  /** Wire two terminals directly, skipping the gesture. */
  connect(a: Terminal, b: Terminal) {
    const w = new Wire(a);
    stage.world.add(w.group);
    world.attachWire(w, b);
  },
};
