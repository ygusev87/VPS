import { expect, it, vi } from 'vitest';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Texture } from 'three';
import { releaseScene } from './scene-resources';

it('releases detached resources once, keeping geometry and maps used by the live world', () => {
  const map = new Texture();
  const material = new MeshBasicMaterial({ map });
  const geometry = new BoxGeometry();
  const live = new Mesh(geometry, new MeshBasicMaterial({ map }));
  const removed = new Group();
  const batch = new InstancedMesh(geometry, material, 2);
  removed.add(batch, new Mesh(geometry, [material, material]));
  const batchDisposed = vi.spyOn(batch, 'dispose');
  const geomDisposed = vi.spyOn(geometry, 'dispose');
  const matDisposed = vi.spyOn(material, 'dispose');
  const mapDisposed = vi.spyOn(map, 'dispose');
  releaseScene([removed], live);
  expect(batchDisposed).toHaveBeenCalledTimes(1);
  expect(matDisposed).toHaveBeenCalledTimes(1);
  expect(geomDisposed).not.toHaveBeenCalled();
  expect(mapDisposed).not.toHaveBeenCalled();
  releaseScene([live], new Group());
  expect(geomDisposed).toHaveBeenCalledTimes(1);
  expect(mapDisposed).toHaveBeenCalledTimes(1);
});
