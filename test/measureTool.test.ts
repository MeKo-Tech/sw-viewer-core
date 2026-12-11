// SwMeasureTool picking without a browser: a stub canvas and just enough of `document`
// for the CSS2D markers.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import * as THREE from "three";
import { analyzeMesh } from "../src/geometry/index.ts";
import { SwMeasureTool, type SwMeasureCallbacks } from "../src/three/measure.ts";
import { buildSwGroup } from "../src/three/scene.ts";
import { SwSectionView } from "../src/three/section.ts";
import type { SwMesh } from "../src/types.ts";
import { cube } from "./meshes.ts";

const W = 400;
const H = 300;

before(() => {
  const g = globalThis as { document?: unknown };
  g.document ??= {
    createElement: () => ({
      style: {},
      className: "",
      textContent: "",
      dataset: {},
      parentNode: null,
      ownerDocument: { defaultView: { Element: class {} } },
      remove() {},
      setAttribute() {},
    }),
  };
});

const setup = (meshes: SwMesh[], callbacks: SwMeasureCallbacks = {}) => {
  const model = buildSwGroup(meshes);
  const scene = new THREE.Scene();
  scene.add(model);
  const camera = new THREE.PerspectiveCamera(45, W / H, 1, 10000);
  camera.position.set(0, 0, 400);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  model.updateMatrixWorld(true);
  const handlers = new Map<string, (ev: unknown) => void>();
  let renders = 0;
  const canvas = {
    addEventListener: (type: string, fn: (ev: unknown) => void) => handlers.set(type, fn),
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    clientHeight: H,
    style: {},
  } as unknown as HTMLCanvasElement;
  const section = new SwSectionView();
  const tool = new SwMeasureTool({
    canvas,
    camera,
    target: new THREE.Vector3(),
    scene,
    section,
    model: () => model,
    edgesVisible: () => true,
    requestRender: () => renders++,
  }, callbacks);
  /** Pointer down and up at one place. */
  const tap = (x: number, y: number, up: [number, number] = [x, y]) => {
    const ev = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, clientX: x, clientY: y };
    handlers.get("pointerdown")!(ev);
    handlers.get("pointerup")!({ ...ev, clientX: up[0], clientY: up[1] });
  };
  /** Redraws asked for while running `fn`. */
  const rendersIn = (fn: () => void) => {
    const before = renders;
    fn();
    return renders - before;
  };
  /** Screen position of a world point. */
  const screen = (p: THREE.Vector3) => {
    const v = p.clone().project(camera);
    return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H] as const;
  };
  return { tool, model, screen, tap, rendersIn };
};

const instances = (n: number): SwMesh[] => {
  const src = cube(40);
  analyzeMesh(src);
  // A row of 40 mm cubes along x, 60 mm apart, centred on the origin.
  return Array.from({ length: n }, (_, i) => ({
    ...src,
    componentId: `C-${i}`,
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 60 * (i - (n - 1) / 2), 0, 0, 1],
  }));
};

describe("SwMeasureTool", () => {
  it("snaps to the corner of the instance under the cursor among many", () => {
    const meshes = instances(9);
    const { tool, screen } = setup(meshes);
    // Front top right corner of instance 5 (centre x = 60).
    const [sx, sy] = screen(new THREE.Vector3(80, 20, 20));
    const hit = tool.pickAt(sx + 2, sy - 1, "point");
    assert.equal(hit?.pick.kind, "point");
    assert.equal(hit?.pick.snap, "corner");
    assert.equal(hit?.pick.meshIndex, 5);
    assert.equal(hit?.pick.componentId, "C-5");
    if (hit?.pick.kind === "point") {
      assert.ok(Math.hypot(hit.pick.point[0] - 80, hit.pick.point[1] - 20, hit.pick.point[2] - 20) < 1e-6);
    }
  });

  it("gives surface points their mesh and component, and prunes them when hidden", () => {
    const meshes = instances(3);
    const { tool, model, screen } = setup(meshes);
    // Middle of the front face of instance 0 (centre x = -60), away from any snap point.
    const [sx, sy] = screen(new THREE.Vector3(-60, 0, 20));
    const hit = tool.pickAt(sx, sy, "point");
    assert.equal(hit?.pick.snap, "surface");
    assert.equal(hit?.pick.meshIndex, 0);
    assert.equal(hit?.pick.componentId, "C-0");

    tool.setMode("point");
    const click = (x: number, y: number) =>
      (tool as unknown as { click(ev: { clientX: number; clientY: number }): void }).click({ clientX: x, clientY: y });
    click(sx, sy);
    const [cx, cy] = screen(new THREE.Vector3(80, 20, 20));
    click(cx, cy);
    assert.deepEqual(tool.picks.map((p) => p.meshIndex), [0, 2]);
    model.children[0].visible = false;
    tool.pruneHidden();
    assert.deepEqual(tool.picks.map((p) => p.meshIndex), [2]);
  });

  it("reports taps while measuring is off, not drags", () => {
    const taps: number[][] = [];
    const { tool, tap } = setup(instances(1), { onIdleTap: (x, y) => taps.push([x, y]) });
    tap(200, 150);
    tap(200, 150, [230, 150]);
    assert.deepEqual(taps, [[200, 150]]);
    assert.equal(tool.meshAt(200, 150)?.componentId, "C-0");
    assert.equal(tool.meshAt(2, 2), null);
    tool.setMode("face");
    tap(200, 150);
    assert.equal(taps.length, 1);
    assert.equal(tool.picks.length, 1);
  });

  it("gives face picks the feature that made the face", () => {
    const [m] = instances(1);
    m.faceRanges = m.faceRanges!.map((r, i) => ({ ...r, featureId: 100 + i, ...(i === 5 ? { seedFeatureId: 7 } : {}) }));
    const { tool } = setup([m]);
    const pick = tool.pickAt(200, 150, "face")!.pick;
    // The +z face is the last one of `cube`.
    assert.equal(pick.kind === "face" && pick.face, 5);
    assert.equal(pick.featureId, 105);
    assert.equal(pick.seedFeatureId, 7);
  });

  it("asks for a redraw on every change of the picture", () => {
    const { tool, model, tap, rendersIn } = setup(instances(1));
    tool.setMode("face");
    assert.ok(rendersIn(() => tap(200, 150)), "select");
    assert.ok(rendersIn(() => tool.refresh()), "refresh");
    assert.ok(rendersIn(() => tool.pin()), "pin");
    assert.ok(rendersIn(() => tool.removePin(1)), "remove pin");
    tap(200, 150);
    tool.pin();
    assert.ok(rendersIn(() => tool.clearPins()), "clear pins");
    tap(200, 150);
    assert.ok(rendersIn(() => tool.clearSelection()), "clear selection");
    tap(200, 150);
    assert.ok(rendersIn(() => tool.setMode("edge")), "mode");
    tool.setMode("face");
    tap(200, 150);
    model.children[0].visible = false;
    assert.ok(rendersIn(() => tool.pruneHidden()), "prune");
    model.children[0].visible = true;
    const move = tool as unknown as { move(ev: { clientX: number; clientY: number }): void };
    assert.ok(rendersIn(() => move.move({ clientX: 200, clientY: 150 })), "hover");
    assert.equal(rendersIn(() => move.move({ clientX: 201, clientY: 150 })), 0, "same hover");
    assert.ok(rendersIn(() => tool.clearHover()), "hover off");
  });

  it("projects only instances near the cursor", () => {
    const meshes = instances(200);
    const { tool, screen } = setup(meshes);
    let projected = 0;
    const project = THREE.Vector3.prototype.project;
    THREE.Vector3.prototype.project = function (this: THREE.Vector3, camera: THREE.Camera) {
      projected++;
      return project.call(this, camera);
    };
    try {
      // Corner of instance 100 (centre x = 30).
      const [sx, sy] = screen(new THREE.Vector3(50, 20, 20));
      const hit = tool.pickAt(sx, sy, "point");
      assert.equal(hit?.pick.snap, "corner");
    } finally {
      THREE.Vector3.prototype.project = project;
    }
    // A cube has 8 corners; without the culling all 200 instances would be projected.
    assert.ok(projected < 8 * 10, `${projected} projections`);
  });
});
