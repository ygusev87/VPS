import * as THREE from 'three';

/** Detaching a scene graph alone leaves the renderer holding WebGL buffers.
 * Dispose only resources no longer used in the displayed scene. Cached model
 * data remains on the CPU and Three can upload it again on a later visit. */
export function releaseScene(removed: THREE.Object3D[], remaining: THREE.Object3D) {
  const resources = new Set<{ dispose(): void }>();
  function visit(root: THREE.Object3D, keep: boolean) {
    const track = (r: { dispose(): void }) => keep ? resources.delete(r) : resources.add(r);
    root.traverse(node => {
      if (node instanceof THREE.InstancedMesh) track(node);
      if (node instanceof THREE.SkinnedMesh && node.skeleton) track(node.skeleton);
      if (!(node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points || node instanceof THREE.Sprite)) return;
      // Sprites share Three's built-in quad.
      if (!(node instanceof THREE.Sprite)) track(node.geometry);
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        track(mat);
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture && !value.isRenderTargetTexture) track(value);
        }
      }
    });
  }
  for (const root of removed) visit(root, false);
  visit(remaining, true);
  for (const resource of resources) resource.dispose();
}
