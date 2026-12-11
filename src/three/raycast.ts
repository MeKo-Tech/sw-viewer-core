// Nearest-hit raycasting over many meshes.

import * as THREE from "three";
import { meshBox } from "./camera.ts";

const box = new THREE.Box3();
const point = new THREE.Vector3();

/**
 * The nearest accepted hit closer than `maxDistance`. Visits the meshes by the distance
 * at which the ray enters their box and stops behind the nearest hit, so only the few
 * meshes in front are tested triangle by triangle.
 */
export const nearestHit = (
  raycaster: THREE.Raycaster,
  meshes: readonly THREE.Mesh[],
  accept: (point: THREE.Vector3) => boolean = () => true,
  maxDistance = Infinity,
): THREE.Intersection | null => {
  const { ray } = raycaster;
  const order: { mesh: THREE.Mesh; entry: number }[] = [];
  for (const mesh of meshes) {
    meshBox(mesh, box);
    // Rounding slack: flat parts have a box without thickness.
    box.expandByScalar(1e-6 * (1 + box.min.distanceTo(box.max)));
    let entry = 0;
    if (!box.containsPoint(ray.origin)) {
      if (!ray.intersectBox(box, point)) continue;
      entry = point.distanceTo(ray.origin);
    }
    if (entry < maxDistance) order.push({ mesh, entry });
  }
  order.sort((a, b) => a.entry - b.entry);
  let best: THREE.Intersection | null = null;
  for (const { mesh, entry } of order) {
    if (best && entry > best.distance) break;
    const hit = raycaster.intersectObject(mesh, false).find((h) => accept(h.point));
    if (hit && hit.distance < (best?.distance ?? maxDistance)) best = hit;
  }
  return best;
};
