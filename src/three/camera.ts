// Camera helpers of the viewer: the depth range around the model and the box to fit.

import * as THREE from "three";
import { swMeshData } from "./scene.ts";

/**
 * Near and far plane for a camera `distance` away from the centre of a model with
 * bounding sphere `radius`, `orbit` away from its orbit target. From outside the near plane
 * stays in front of the sphere, with room for dimension lines; inside it shrinks with
 * the orbit distance, so zooming into a large assembly does not cut off its faces. The
 * far plane costs next to no depth precision.
 */
export const clipRange = (distance: number, radius: number, orbit: number): { near: number; far: number } => {
  const r = radius > 0 && Number.isFinite(radius) ? radius : 1;
  const closest = Math.min(1e-3 * r, Math.max(1e-5 * r, 0.01 * orbit));
  return { near: Math.max(distance - 1.25 * r, 0.2 * (distance - r), closest), far: distance + 100 * r };
};

const box = new THREE.Box3();

/** World box of the mesh's faces (from its geometry's bounding box; call after `updateMatrixWorld`). */
export const meshBox = (mesh: THREE.Mesh, target = new THREE.Box3()): THREE.Box3 => {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  return target.copy(g.boundingBox!).applyMatrix4(mesh.matrixWorld);
};

/** World box of the visible model meshes below `group` that `filter` lets through; null when there are none. */
export const visibleBox = (group: THREE.Object3D, filter: (componentId: string | undefined) => boolean = () => true): THREE.Box3 | null => {
  group.updateMatrixWorld(true);
  const out = new THREE.Box3();
  for (const o of group.children) {
    const data = swMeshData(o);
    if (data && o.visible && o instanceof THREE.Mesh && filter(data.componentId)) out.union(meshBox(o, box));
  }
  return out.isEmpty() ? null : out;
};
