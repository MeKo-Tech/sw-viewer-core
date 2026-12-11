// Display modes and the selection tint on the materials of a built group.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import { analyzeMesh } from "../src/geometry/index.ts";
import { applyDisplay, edgeColor, faceStyle, SELECTED_COLOR } from "../src/three/displayMode.ts";
import { applyPartColors, buildSwGroup, EDGE_COLOR, swMeshData } from "../src/three/scene.ts";
import { SwSectionView } from "../src/three/section.ts";
import { cube } from "./meshes.ts";

const setup = () => {
  const src = cube(10);
  analyzeMesh(src);
  // Two instances sharing geometry, and a mesh whose edges exceeded the analysis budget.
  const group = buildSwGroup([
    { ...src, componentId: "A" },
    { ...src, componentId: "B" },
    { ...cube(5), componentId: "C" },
  ]);
  const mesh = (i: number) => group.children[i] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>;
  const edges = (i: number) => swMeshData(mesh(i))!.edgeLines as THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  return { group, mesh, mat: (i: number) => mesh(i).material, edges };
};

describe("faceStyle", () => {
  it("wireframe faces write depth only, x-ray faces colour only", () => {
    assert.deepEqual(faceStyle("shaded", true), { transparent: false, opacity: 1, depthWrite: true, colorWrite: true });
    const xray = faceStyle("xray", true);
    assert.equal(xray.depthWrite, false);
    assert.ok(xray.transparent && xray.opacity < 0.5 && xray.colorWrite);
    assert.deepEqual(faceStyle("wireframe", true), { transparent: false, opacity: 1, depthWrite: true, colorWrite: false });
  });

  it("a mesh without edges stays visible as glass in wireframe", () => {
    const s = faceStyle("wireframe", false);
    assert.ok(s.colorWrite && s.transparent);
  });
});

describe("applyDisplay", () => {
  it("wireframe shows the edges regardless of the toggle and restores them", () => {
    const { group, mesh, edges } = setup();
    applyDisplay(group, { mode: "shaded", edges: false });
    assert.equal(edges(0).visible, false);
    applyDisplay(group, { mode: "wireframe", edges: false });
    assert.equal(edges(0).visible, true);
    // Still there for picking.
    assert.equal(mesh(0).visible, true);
    applyDisplay(group, { mode: "shaded", edges: false });
    assert.equal(edges(0).visible, false);
  });

  it("edges are drawn after all faces and before the section's stencil pass", () => {
    const { group, mesh, edges } = setup();
    const section = new SwSectionView();
    section.setModel(group, { min: [-5, -5, -5], max: [5, 5, 5] });
    section.set({ kind: "axis", axis: "x" });
    const stencil = mesh(0).children.find((c) => c.userData.swStencil) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    assert.ok(mesh(0).renderOrder < edges(0).renderOrder);
    assert.ok(edges(0).renderOrder < stencil.renderOrder);
    // The stencil meshes are not model meshes: their materials stay as they are.
    applyDisplay(group, { mode: "xray", edges: true });
    assert.equal(stencil.material.colorWrite, false);
    assert.equal(stencil.material.transparent, false);
    section.dispose();
  });

  it("x-ray recompiles opaque materials once and returns to them", () => {
    const { group, mat } = setup();
    const v0 = mat(0).version;
    applyDisplay(group, { mode: "xray", edges: true });
    assert.equal(mat(0).version, v0 + 1);
    assert.equal(mat(0).transparent, true);
    assert.equal(mat(0).forceSinglePass, true);
    applyDisplay(group, { mode: "xray", edges: true });
    assert.equal(mat(0).version, v0 + 1);
    applyDisplay(group, { mode: "shaded", edges: true });
    assert.deepEqual(
      [mat(0).transparent, mat(0).opacity, mat(0).depthWrite, mat(0).colorWrite],
      [false, 1, true, true],
    );
  });

  it("tints faces and edges of the selected component only, next to part colours", () => {
    const { group, mat, edges } = setup();
    const selectedEdges = new THREE.LineBasicMaterial({ color: SELECTED_COLOR });
    const base = edges(0).material;
    const selected = new Set(["A"]);
    applyDisplay(group, { mode: "shaded", edges: true, selected, selectedEdges });
    applyPartColors(group, new Map([["A", [1, 0, 0]]]));
    assert.equal(mat(0).emissive.getHex(), SELECTED_COLOR);
    assert.equal(mat(0).color.getHex(), 0xff0000);
    assert.equal(edges(0).material, selectedEdges);
    // Shares the geometry, not the tint.
    assert.equal(mat(1).emissive.getHex(), 0);
    assert.equal(edges(1).material, base);
    applyDisplay(group, { mode: "wireframe", edges: false, selected, selectedEdges });
    assert.equal(edges(0).material, selectedEdges);
    // Before disposing: the model's own material is back.
    applyDisplay(group, { mode: "wireframe", edges: false });
    assert.equal(edges(0).material, base);
    assert.equal(mat(0).emissive.getHex(), 0);
  });

  it("lightens edges that stand on a dark background", () => {
    const { group, edges } = setup();
    assert.equal(edgeColor("shaded", 0x000000), EDGE_COLOR);
    assert.equal(edgeColor("wireframe", "#ffffff"), EDGE_COLOR);
    applyDisplay(group, { mode: "wireframe", edges: true, background: 0x101418 });
    assert.notEqual(edges(0).material.color.getHex(), EDGE_COLOR);
    applyDisplay(group, { mode: "shaded", edges: true, background: 0x101418 });
    assert.equal(edges(0).material.color.getHex(), EDGE_COLOR);
  });
});
