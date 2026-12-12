// Card pictures are rendered from the same 3D models as the table, so the
// tray and the level picker always match what the child will see.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { LightColor, PartKind } from './parts/base';
import { createPart, itemKey } from './parts/catalog';

const cache = new Map<string, string>();

export function renderThumbs(items: { kind: PartKind; color?: LightColor }[]): void {
  const size = 256;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  // Same soft room reflections as the table, so brass and steel are not black.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight('#fffaf0', '#d9c5ac', 1.8));
  const sun = new THREE.DirectionalLight('#fff3df', 2.4);
  sun.position.set(-4, 10, 6);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);

  for (const item of items) {
    const key = itemKey(item);
    for (const lit of [false, true]) {
      const part = createPart(item.kind, item.color);
      if (lit) {
        part.state = { level: 1, current: 0.3, voltage: 2, reversed: false, shorted: false };
        part.closed = true;
      }
      // Let springs and glows settle.
      for (let i = 0; i < 40; i++) part.update(0.05);
      scene.add(part.root);
      // Include bases and posts. Neither is guaranteed to cast a shadow.
      const box = new THREE.Box3();
      part.root.updateMatrixWorld(true);
      part.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.visible || (!m.castShadow && !m.userData.plate && !Array.isArray(m.material) && m.material.transparent)) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
      });
      const center = box.getCenter(new THREE.Vector3());
      if (box.isEmpty()) box.setFromObject(part.root).getCenter(center);
      const dir = new THREE.Vector3(0.25, 0.75, 1).normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize();
      const up = new THREE.Vector3().crossVectors(dir, right);
      const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.96;
      let distance = 1;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(center);
        distance = Math.max(distance, corner.dot(dir) + Math.max(Math.abs(corner.dot(right)), Math.abs(corner.dot(up))) / slope);
      }
      camera.position.copy(center).addScaledVector(dir, distance);
      camera.lookAt(center);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      cache.set(`${key}|${lit}`, url);
      // The first variant of a kind also answers for the plain kind.
      if (!cache.has(`${item.kind}|${lit}`)) cache.set(`${item.kind}|${lit}`, url);
      part.root.removeFromParent();
    }
  }
  pmrem.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}

/** Picture of a part kind or catalog item key (see itemKey). */
export function thumb(key: string, lit = false): string {
  return cache.get(`${key}|${lit}`) ?? '';
}
