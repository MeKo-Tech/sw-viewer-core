// Depth range, fit boxes and nearest-hit raycasting.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import { clipRange, visibleBox } from "../src/three/camera.ts";
import { nearestHit } from "../src/three/raycast.ts";
import { buildSwGroup } from "../src/three/scene.ts";
import type { SwMesh } from "../src/types.ts";
import { cube } from "./meshes.ts";

const at = (x: number): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];

/** 10 mm cubes along x, 20 mm apart, sharing their buffers. */
const row = (n: number): SwMesh[] => {
  const src = cube(10);
  return Array.from({ length: n }, (_, i) => ({ ...src, componentId: `C-${i}`, matrix: at(20 * i) }));
};

describe("clipRange", () => {
  it("encloses the model from outside", () => {
    const { near, far } = clipRange(1000, 100, 1000);
    assert.equal(near, 875);
    assert.ok(far > 1100);
  });

  it("does not cut faces near the camera inside a large assembly", () => {
    // 5 m assembly, the camera 20 mm in front of the orbit target near its rim.
    const { near, far } = clipRange(2400, 2500, 20);
    assert.ok(near < 1, `near ${near}`);
    assert.ok(near > 0);
    assert.ok(far > 4900);
  });

  it("keeps the depth resolution sane", () => {
    // 24 bit depth: step ≈ z² / (near · 2^24).
    const step = (z: number, near: number) => (z * z) / (near * 2 ** 24);
    for (const distance of [260, 150, 100]) {
      const { near } = clipRange(distance, 100, distance);
      assert.ok(step(distance, near) < 0.01, `${distance}: ${step(distance, near)}`);
    }
  });

  it("survives a model without extent", () => {
    for (const r of [0, NaN]) {
      const { near, far } = clipRange(5, r, 5);
      assert.ok(near > 0 && far > near);
    }
  });
});

describe("visibleBox", () => {
  it("skips hidden meshes and honours the filter", () => {
    const group = buildSwGroup(row(3));
    const x = (b: THREE.Box3 | null) => b && [b.min.x, b.max.x];
    assert.deepEqual(x(visibleBox(group)), [-5, 45]);
    group.children[2].visible = false;
    assert.deepEqual(x(visibleBox(group)), [-5, 25]);
    assert.deepEqual(x(visibleBox(group, (id) => id === "C-1")), [15, 25]);
    assert.equal(visibleBox(group, (id) => id === "C-2"), null);
  });
});

describe("nearestHit", () => {
  const scene = (n: number) => {
    const group = buildSwGroup(row(n));
    group.updateMatrixWorld(true);
    return group.children as THREE.Mesh[];
  };
  const along = (origin: [number, number, number], dir: [number, number, number]) =>
    new THREE.Raycaster(new THREE.Vector3(...origin), new THREE.Vector3(...dir));

  it("finds what testing every mesh finds", () => {
    const meshes = scene(6);
    for (const dir of [[1, 0.01, 0.02], [1, 0.2, 0], [-1, 0, 0], [1, 0, 0]] as [number, number, number][]) {
      const ray = along([-50, 0.3, 0.7], new THREE.Vector3(...dir).normalize().toArray());
      const all = ray.intersectObjects(meshes, false)[0];
      const hit = nearestHit(ray, meshes);
      assert.equal(hit?.object, all?.object);
      assert.equal(hit?.distance, all?.distance);
    }
  });

  it("goes on behind rejected hits and stops at the maximum distance", () => {
    const meshes = scene(6);
    const ray = along([-50, 1, 2], [1, 0, 0]);
    // Cut away everything left of x = 30: the third cube's left face (x = 35) is next.
    assert.ok(Math.abs(nearestHit(ray, meshes, (p) => p.x > 30)!.point.x - 35) < 1e-6);
    // From inside a box.
    assert.ok(Math.abs(nearestHit(along([0, 1, 2], [1, 0, 0]), meshes)!.point.x - 5) < 1e-6);
    assert.equal(nearestHit(ray, meshes, undefined, 40), null);
  });

  it("tests only the meshes in front", () => {
    const meshes = scene(50);
    const ray = along([-50, 1, 2], [1, 0, 0]);
    let tested = 0;
    const raycast = THREE.Mesh.prototype.raycast;
    THREE.Mesh.prototype.raycast = function (...args) {
      tested++;
      return raycast.apply(this, args);
    };
    try {
      assert.ok(nearestHit(ray, meshes));
    } finally {
      THREE.Mesh.prototype.raycast = raycast;
    }
    assert.equal(tested, 1);
  });
});
