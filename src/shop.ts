import * as THREE from 'three';
import { model } from './parts/assets';
import { mesh, mat } from './parts/kit';
import type { Paint } from './delivery';

/** A stand-in teddy: body, head, ears, snout, paws. */
export function teddy(color: string): THREE.Group {
  const g = new THREE.Group();
  const m = mat(color, 0.6);
  const ball = (r: number, x: number, y: number, z: number) => {
    const b = mesh(new THREE.SphereGeometry(r, 14, 10), m);
    b.position.set(x, y, z);
    g.add(b);
  };
  ball(0.22, 0, 0.28, 0);
  ball(0.17, 0, 0.58, 0);
  ball(0.07, -0.12, 0.72, 0);
  ball(0.07, 0.12, 0.72, 0);
  ball(0.07, 0, 0.55, 0.15);
  for (const x of [-0.2, 0.2]) ball(0.08, x, 0.32, 0.05);
  for (const x of [-0.12, 0.12]) ball(0.09, x, 0.08, 0.06);
  return g;
}

// One bear travels in the bed, hops to the plinth and stays there.
// Distances use the fitted lorry's actual bed height and wheel radius.
export const shopView = [new THREE.Vector3(47.7, 0, -22.7), new THREE.Vector3(52.3, 0, -18.1)];
const depth = 2.65;
const bed = 0.893 * depth / 5;
const start = 43.4, stop = 50.75, end = 58.4, lane = -18.42;
const stand = new THREE.Vector3(50.35, 0.36, -20.21);

export function displayBear(paint: Paint, travel: boolean, night: number) {
  const root = new THREE.Group();
  root.name = 'shop-display';
  const bear = model('factory-product-bear', { height: 1.23 }) ?? teddy(paint.tint);
  // Tip the face towards the overhead camera and put the feet back on the surface.
  const body = new THREE.Group();
  body.add(...bear.children.slice());
  body.rotation.x = -0.46;
  const bounds = new THREE.Box3().setFromObject(body, true);
  body.position.set(0, -bounds.min.y, -(bounds.min.z + bounds.max.z) / 2);
  bear.add(body);
  bear.name = 'shop-bear';
  bear.userData.paint = paint.id;
  bear.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    if (m.map) {
      m.color.set(paint.tint);
      m.emissiveMap = m.map;
      m.emissive.set(paint.tint).multiplyScalar(0.05 + 0.47 * night);
      m.color.multiplyScalar(0.72);
    }
  });
  bear.position.copy(stand);
  bear.rotation.y = -0.15;
  root.add(bear);
  for (const [r, h, y, color] of [
    [0.79, 0.11, 0.055, '#127d88'], [0.73, 0.15, 0.185, '#ffc750'], [0.79, 0.1, 0.31, '#ffefdb'],
  ] as const) {
    const disk = mesh(new THREE.CylinderGeometry(r, r, h, 40), mat(color));
    disk.position.set(stand.x, y, stand.z);
    root.add(disk);
  }
  const van = travel ? model('factory-delivery-lorry', { depth }) : null;
  const wheels: { node: THREE.Object3D; radius: number }[] = [];
  if (van) {
    van.name = 'shop-lorry';
    van.rotation.y = Math.PI / 2;
    van.updateMatrixWorld(true);
    van.traverse(node => {
      if (!node.name.startsWith('wheel-')) return;
      const bounds = new THREE.Box3().setFromObject(node, true);
      wheels.push({ node, radius: (bounds.max.y - bounds.min.y) / 2 });
    });
    root.add(van);
  }
  root.traverse(o => o.raycast = () => {});
  const lift = new THREE.Vector3(stop - 0.4, bed, lane);
  const clamp = (t: number) => THREE.MathUtils.clamp(t, 0, 1);
  function pose(time: number) {
    if (!van) return;
    const approach = clamp(time / 2.55);
    const away = clamp((time - 3.65) / 1.95);
    const x = stop - (stop - start) * (1 - approach) ** 1.5 + (end - stop) * away ** 1.5;
    // Pass on the near side of the shopkeeper, then clear the bin on the right.
    const z = lane + 0.53 * (1 - THREE.MathUtils.smoothstep(x, 48, 50.5));
    van.position.set(x, 0, z);
    van.visible = away < 1;
    for (const { node, radius } of wheels) node.rotation.x = (x - start) / radius;
    const t = clamp((time - 2.7) / 0.85);
    bear.position.lerpVectors(lift, stand, t);
    if (approach < 1) {
      bear.position.x += x - stop;
      bear.position.z = z;
    }
    bear.position.y += 4 * t * (1 - t) * 1.18;
    bear.rotation.y = 0.32 - t * 0.47;
  }
  if (travel) pose(0);
  return { root, pose, stand, van };
}
