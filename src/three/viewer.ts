// A complete three.js viewer for parse results: renderer, lights, orbit controls and
// resize handling, mounted into a container element, with model edges, component
// visibility, section views, measuring and an orientation cube. Used by the React
// component and usable on its own.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { describe, type SwMeasureItem } from "../geometry/measure.ts";
import type { SwComponentNode, SwDisplayMode, SwParseResult, Vec3 } from "../types.ts";
import { clipRange, visibleBox } from "./camera.ts";
import { componentParents, componentSubtree, initialHiddenComponents, isComponentHidden, partColors, setComponentHidden } from "./components.ts";
import { applyDisplay, edgesShown, SELECTED_COLOR } from "./displayMode.ts";
import { SwFrameScheduler } from "./frames.ts";
import { SwMeasureTool, type SwPinnedMeasurement } from "./measure.ts";
import { formatDimension as formatDimensionDefault, type SwMeasureMode, type SwMeasurement, type SwViewerPick } from "./measureModel.ts";
import { applyPartColors, buildSwGroup, disposeObject, fitCamera, fitDistance, swMeshData } from "./scene.ts";
import { canvasPng, composeScreenshot } from "./screenshot.ts";
import { contourDelay, type SwBox, type SwSectionSpec, SwSectionView, sectionFromDescription } from "./section.ts";
import {
  defaultViewCubeLabels,
  type SwStandardView,
  SwViewCube,
  type SwViewCubeColors,
  type SwViewCubeLabels,
  VIEW_DIRECTIONS,
  viewCubeColorsFromCss,
} from "./viewCube.ts";

/** `file`: colours as saved in the file; `part`: one palette colour per part file (assemblies). */
export type SwColorMode = "file" | "part";

export interface SwViewerOptions {
  /** Clear color, default white. */
  background?: THREE.ColorRepresentation;
  /** Default `window.devicePixelRatio`. */
  pixelRatio?: number;
  /** Upper bound for the pixel ratio, e.g. 2 on tablets to save fill rate. */
  maxPixelRatio?: number;
  /**
   * "fixed" (default): the key light stays at world direction (1,1,1), so the shading
   * changes while orbiting, like moin-bridge's StepViewer. "headlight": the key light
   * moves with the camera.
   */
  lighting?: "fixed" | "headlight";
  /** Called after the first frame with a new model was drawn. */
  onFirstFrame?: () => void;
  /** Show the model edges (default true). */
  edges?: boolean;
  /** Initial colour mode (default "file"). */
  colorMode?: SwColorMode;
  /** Initial display mode (default "shaded"). */
  displayMode?: SwDisplayMode;
  /** Show the orientation cube in the top-right corner (default false). */
  viewCube?: boolean;
  /** Texts on the cube faces (default English). */
  viewCubeLabels?: SwViewCubeLabels;
  /**
   * Cube colours. Unset ones come from the `--sw-cube-*` custom properties on the
   * container (read when the cube is created), else the defaults.
   */
  viewCubeColors?: Partial<SwViewCubeColors>;
  /** Text of a dimension label (default `formatDimension`, e.g. `Ø20.000`). */
  formatDimension?: (item: SwMeasureItem) => string;
  /** The measurement after every selection change; null when nothing is selected. */
  onMeasure?: (measurement: SwMeasurement | null) => void;
  /** The picked elements after every selection change. */
  onSelect?: (picks: SwViewerPick[]) => void;
  /** The pinned dimensions after pinning, removing or clearing. */
  onPinsChange?: (pins: SwPinnedMeasurement[]) => void;
  /**
   * A tap or click on a component while measuring is off: its id, or null for empty
   * space. Not called for models without components. Only reports; select it with
   * `setSelectedComponent`.
   */
  onComponentPick?: (id: string | null) => void;
}

/**
 * The viewer draws on demand. Whoever changes `scene`, `camera`, `controls` or
 * `renderer` directly must call `requestRender()` afterwards.
 */
export interface SwViewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  /** Renders the dimension labels; its element overlays the canvas. */
  readonly labelRenderer: CSS2DRenderer;
  /** Shows the meshes of `result` (or clears the model for null) and fits the camera. */
  setModel(result: SwParseResult | null): THREE.Group | null;
  /** Draws a frame soon; needed after changing the scene, camera or controls directly. */
  requestRender(): void;
  /** Fits the camera to the visible part of the model again. */
  resetView(): void;
  /** Frames the selected component, else the visible part of the model, keeping the view direction. */
  fitSelection(options?: { animate?: boolean }): void;
  setBackground(color: THREE.ColorRepresentation): void;
  /** Opaque, see-through (`xray`), or edges only with hidden lines removed (`wireframe`). */
  setDisplayMode(mode: SwDisplayMode): void;
  /** Highlights a component and its sub-tree; null for none. Cleared by `setModel`. */
  setSelectedComponent(id: string | null): void;
  /**
   * PNG of the current view in canvas pixels, with background and dimension labels,
   * without the orientation cube.
   */
  screenshot(): Promise<Blob>;
  /** Shows or hides the model edges (`wireframe` shows them anyway). */
  setEdgesVisible(visible: boolean): void;
  /** Shows or hides a component and its sub-tree. */
  setComponentVisible(id: string, visible: boolean): void;
  /** Replaces the set of hidden component ids (children of hidden nodes are hidden too). */
  setHiddenComponents(ids: readonly string[]): void;
  getHiddenComponents(): string[];
  setColorMode(mode: SwColorMode): void;
  /** Sets or clears the section. */
  setSection(spec: SwSectionSpec | null): void;
  getSection(): SwSectionSpec | null;
  /** World bounding box of the model (from `result.stats`), null without a model. */
  getBox(): SwBox | null;
  /**
   * Waits for a click on a planar face (`face`: cut parallel to it) or on a cylinder,
   * cone or circle (`cylinder`: cut through its axis) and returns the section spec,
   * without applying it. Null when cancelled (Escape, `cancelSectionPick`, new model).
   */
  pickSectionTarget(kind: "face" | "cylinder"): Promise<SwSectionSpec | null>;
  cancelSectionPick(): void;
  /** Turns measuring on with a pick filter, or off with null. */
  setMeasureMode(mode: SwMeasureMode | null): void;
  getMeasurement(): SwMeasurement | null;
  /** Keeps the current dimensions on screen; null when nothing is measured. */
  pinMeasurement(): SwPinnedMeasurement | null;
  removePinnedMeasurement(id: number): void;
  getPinnedMeasurements(): SwPinnedMeasurement[];
  /** Clears the selection and the pinned dimensions. */
  clearMeasurements(): void;
  clearSelection(): void;
  /** Replaces the dimension label formatter (null: default) and redraws. */
  setMeasureFormatter(format: ((item: SwMeasureItem) => string) | null): void;
  /** Turns the camera to a standard view (or a direction from the target to the camera) and fits the visible model. */
  setView(view: SwStandardView | Vec3, options?: { animate?: boolean; fit?: boolean }): void;
  /** Shows, hides or rebuilds the cube; omitted labels and colours keep the current ones. */
  setViewCube(visible: boolean, labels?: SwViewCubeLabels, colors?: Partial<SwViewCubeColors>): void;
  /** Stops rendering, frees all GPU resources and releases the WebGL context. */
  dispose(): void;
}

const OVERLAY_CSS = `
:where(.sw-labels){position:absolute;inset:0;pointer-events:none;overflow:hidden}
:where(.sw-dim){background:var(--sw-dim-bg,#fff);color:var(--sw-dim,#c2410c);border:1px solid var(--sw-dim,#c2410c);border-radius:4px;padding:1px 6px;font:600 12px/1.4 system-ui,sans-serif;white-space:nowrap;font-variant-numeric:tabular-nums}
:where(.sw-dim-end){width:5px;height:5px;border-radius:50%;background:var(--sw-dim,#d9480f)}
:where(.sw-measure-point){width:8px;height:8px;border-radius:50%;background:var(--sw-pick,#3d8bfd);box-shadow:0 0 0 2px #fff,0 0 0 3px var(--sw-pick,#3d8bfd)}
:where(.sw-measure-point.sw-hover){opacity:.65}
:where(.sw-snap){width:0;height:0}
:where(.sw-snap)::before{content:"";position:absolute;left:-6px;top:-6px;width:12px;height:12px;box-sizing:border-box;border:2px solid var(--sw-snap,#1d5fc9);border-radius:50%}
:where(.sw-snap[data-kind=corner])::before{border-radius:0}
:where(.sw-snap[data-kind=midpoint])::before{border-radius:0;transform:rotate(45deg) scale(.85)}
`;

/** Adds the low-specificity default styles of the dimension labels once per document. */
const injectOverlayStyles = (doc: Document) => {
  if (doc.getElementById("sw-viewer-overlay-css")) return;
  const style = doc.createElement("style");
  style.id = "sw-viewer-overlay-css";
  style.textContent = OVERLAY_CSS;
  doc.head.prepend(style);
};

/** Avoids a degenerate up vector for straight top/bottom views. */
const safeDir = (d: THREE.Vector3) => {
  d.normalize();
  if (Math.abs(d.x) < 1e-6 && Math.abs(d.z) < 1e-6) d.set(0, Math.sign(d.y) || 1, 1e-4).normalize();
  return d;
};

/**
 * Creates the viewer inside `container`. Throws when WebGL is unavailable (or the
 * browser's context limit is reached); callers should catch that and show a fallback.
 */
export const createSwViewer = (container: HTMLElement, options: SwViewerOptions = {}): SwViewer => {
  // stencil: the closed section cap; localClipping: the section plane.
  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
  renderer.localClippingEnabled = true;
  const pixelRatio = () => Math.min(options.pixelRatio ?? window.devicePixelRatio, options.maxPixelRatio ?? Infinity);
  renderer.setPixelRatio(pixelRatio());
  let background: THREE.ColorRepresentation = options.background ?? 0xffffff;
  renderer.setClearColor(background, 1);
  const canvas = renderer.domElement;
  canvas.style.display = "block";
  canvas.style.outline = "none";
  canvas.tabIndex = 0;
  container.prepend(canvas);

  injectOverlayStyles(container.ownerDocument);
  // The label overlay is absolutely positioned over the canvas; in a static container it
  // would align with some outer ancestor instead. Restored on dispose.
  const view = container.ownerDocument.defaultView;
  const restorePosition =
    view && view.getComputedStyle(container).position === "static" ? container.style.position : undefined;
  if (restorePosition !== undefined) container.style.position = "relative";
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = "sw-labels";
  Object.assign(labelRenderer.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
  canvas.after(labelRenderer.domElement);

  const scene = new THREE.Scene();
  // three.js divides diffuse light by π. Together the lights stay below clipping, so
  // the faces of a white part still differ; the ground colour keeps undersides readable.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 0.5 * Math.PI));
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.5 * Math.PI);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  if (options.lighting === "headlight") {
    camera.add(dirLight);
  } else {
    scene.add(dirLight);
  }
  dirLight.position.set(1, 1, 1);
  scene.add(camera);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  let model: THREE.Group | null = null;
  let result: SwParseResult | null = null;
  let box: SwBox | null = null;
  /** Bounding sphere of the whole model, for the depth range. */
  let sphere: THREE.Sphere | null = null;
  let firstFramePending = false;
  let edgesVisible = options.edges ?? true;
  let colorMode: SwColorMode = options.colorMode ?? "file";
  let displayMode: SwDisplayMode = options.displayMode ?? "shaded";
  let selected: ReadonlySet<string> | null = null;
  const selectedEdges = new THREE.LineBasicMaterial({ color: SELECTED_COLOR });
  let hidden = new Set<string>();
  let parents = new Map<string, string>();
  let components: SwComponentNode[] | undefined;

  const section = new SwSectionView();
  scene.add(section.group);
  // The contour is computed right before the next frame, or once the section rests when
  // that takes long; the clipped model and its cap follow at once.
  let contourDue = false;
  let contourTimer: ReturnType<typeof setTimeout> | undefined;
  let contourMs: number | undefined;
  let triangles = 0;
  const scheduleContours = () => {
    section.clearContours();
    clearTimeout(contourTimer);
    contourDue = false;
    if (section.active) {
      const due = () => {
        contourDue = true;
        requestRender();
      };
      const delay = contourDelay(triangles, contourMs);
      if (delay) contourTimer = setTimeout(due, delay);
      else due();
    }
    requestRender();
  };
  const computeContours = () => {
    contourDue = false;
    const t0 = performance.now();
    section.updateContours();
    if (section.contours) contourMs = performance.now() - t0;
  };

  const measure = new SwMeasureTool(
    {
      canvas,
      camera,
      target: controls.target,
      scene,
      section,
      model: () => model,
      edgesVisible: () => edgesShown(displayMode, edgesVisible),
      requestRender: () => requestRender(),
    },
    {
      onMeasure: (m) => options.onMeasure?.(m),
      onSelect: (p) => options.onSelect?.(p),
      onPinsChange: (p) => options.onPinsChange?.(p),
      onIdleTap: (x, y) => {
        if (!options.onComponentPick || !result?.meshes.some((m) => m.componentId !== undefined)) return;
        const hit = measure.meshAt(x, y);
        if (!hit) options.onComponentPick(null);
        else if (hit.componentId !== undefined) options.onComponentPick(hit.componentId);
      },
    },
  );
  if (options.formatDimension) measure.format = options.formatDimension;

  let cubeLabels = options.viewCubeLabels ?? defaultViewCubeLabels;
  let cubeColors = options.viewCubeColors ?? {};
  const makeCube = () => {
    const c = new SwViewCube(cubeLabels, { ...viewCubeColorsFromCss(container), ...cubeColors });
    c.onHoverChange = () => requestRender();
    return c;
  };
  let cube: SwViewCube | null = options.viewCube ? makeCube() : null;

  // ---------- camera animation ----------
  let anim: { from: THREE.Vector3; to: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; d0: number; d1: number; start: number } | null = null;
  const ANIM_MS = 400;

  /** What fitting the model shows: the visible components, or all when none is visible. */
  const fitBox = (): THREE.Box3 | null => {
    if (!model || !box) return null;
    const all = new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max));
    if (model.children.every((o) => o.visible)) return all;
    return visibleBox(model) ?? all;
  };

  /** Ends damping still under way, so it neither shifts an animation's end nor drifts on later. */
  const stopInertia = () => {
    const position = camera.position.clone();
    const target = controls.target.clone();
    const factor = controls.dampingFactor;
    controls.dampingFactor = 1;
    controls.update();
    controls.dampingFactor = factor;
    camera.position.copy(position);
    controls.target.copy(target);
  };

  /** Turns the camera to `dir` (from the target to the camera), fitting `fit` when given. */
  const moveCamera = (dir: THREE.Vector3, fit: THREE.Box3 | null, animate = true) => {
    stopInertia();
    const from = camera.position.clone().sub(controls.target);
    const toDir = safeDir(dir);
    const d1 = fit ? fitDistance(camera, fit, toDir) : from.length() || 1;
    const d0 = from.length() || d1;
    camera.up.set(0, 1, 0);
    anim = {
      from: from.normalize(),
      to: toDir,
      t0: controls.target.clone(),
      t1: fit ? fit.getCenter(new THREE.Vector3()) : controls.target.clone(),
      d0,
      d1,
      start: performance.now(),
    };
    if (!animate) stepAnim(anim.start + ANIM_MS);
    requestRender();
  };

  const setView: SwViewer["setView"] = (view, opts = {}) => {
    const fit = fitBox();
    if (!fit) return;
    const dir = new THREE.Vector3(...(typeof view === "string" ? VIEW_DIRECTIONS[view] : view));
    moveCamera(dir, (opts.fit ?? true) ? fit : null, opts.animate);
  };

  const stepAnim = (now: number) => {
    if (!anim) return;
    // The frame time can lie before the start.
    const t = Math.min(1, Math.max(0, (now - anim.start) / ANIM_MS));
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    const q = new THREE.Quaternion().setFromUnitVectors(anim.from, anim.to);
    const dir = anim.from.clone().applyQuaternion(new THREE.Quaternion().slerp(q, e));
    if (t >= 1) dir.copy(anim.to);
    const target = anim.t0.clone().lerp(anim.t1, e);
    const dist = anim.d0 + (anim.d1 - anim.d0) * e;
    controls.target.copy(target);
    camera.position.copy(target).add(safeDir(dir).multiplyScalar(dist));
    camera.lookAt(target);
    if (t >= 1) anim = null;
  };

  // ---------- rendering on demand ----------
  /** Sets near and far for the current camera position. */
  const updateClipRange = () => {
    if (!sphere) return;
    const { near, far } = clipRange(
      camera.position.distanceTo(sphere.center),
      sphere.radius,
      camera.position.distanceTo(controls.target),
    );
    if (near === camera.near && far === camera.far) return;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  };

  let dragging = false;
  /** Advances the damping; true while the camera still moves visibly. */
  const updateControls = () => {
    const position = camera.position.clone();
    const target = controls.target.clone();
    controls.update();
    const moved = position.distanceTo(camera.position) + target.distanceTo(controls.target);
    // A drag may move less than this per frame, so it must not lose its damping.
    if (dragging || moved > 1e-5 * camera.position.distanceTo(controls.target)) return true;
    stopInertia();
    return false;
  };

  const renderScene = () => {
    updateClipRange();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };

  const frames = new SwFrameScheduler((now) => {
    if (contourDue) computeContours();
    if (anim) stepAnim(now);
    const moving = updateControls();
    renderScene();
    if (cube && model) cube.render(renderer, camera, controls.target);
    if (firstFramePending) {
      firstFramePending = false;
      options.onFirstFrame?.();
    }
    return moving || anim !== null;
  });
  const requestRender = frames.request;
  controls.addEventListener("change", requestRender);
  // Orbiting, panning or zooming takes over from a camera animation.
  controls.addEventListener("start", () => {
    anim = null;
    dragging = true;
    requestRender();
  });
  controls.addEventListener("end", () => {
    dragging = false;
  });

  // ---------- resize ----------
  let size = [0, 0, 0];
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    const ratio = pixelRatio();
    if (!w || !h) return;
    if (w === size[0] && h === size[1] && ratio === size[2]) {
      // Perhaps shown again after having been hidden.
      requestRender();
      return;
    }
    size = [w, h, ratio];
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Resizing blanks the canvas; draw before the browser shows that.
    frames.flush(performance.now());
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  // ---------- events ----------
  const cleanup: (() => void)[] = [];
  const listen = <E extends Event>(target: EventTarget, type: string, fn: (ev: E) => void, capture = false) => {
    target.addEventListener(type, fn as EventListener, capture);
    cleanup.push(() => target.removeEventListener(type, fn as EventListener, capture));
  };
  if (view) {
    // Moving to a screen with another pixel ratio resizes nothing.
    let query: MediaQueryList | undefined;
    const watch = () => {
      query?.removeEventListener("change", onRatio);
      query = view.matchMedia?.(`(resolution: ${view.devicePixelRatio}dppx)`);
      query?.addEventListener("change", onRatio);
    };
    const onRatio = () => {
      watch();
      resize();
    };
    watch();
    cleanup.push(() => query?.removeEventListener("change", onRatio));
    // Back from the background or the back/forward cache.
    listen(container.ownerDocument, "visibilitychange", requestRender);
    listen(view, "pageshow", requestRender);
  }
  // After three's own handler, which sets up the context again but forgets the clear color.
  listen(canvas, "webglcontextrestored", () => {
    renderer.setClearColor(background, 1);
    requestRender();
  });
  const onCube = (ev: PointerEvent | MouseEvent) =>
    !!cube && !!model && ev.target === canvas && cube.contains(ev.clientX, ev.clientY, canvas.getBoundingClientRect());
  // View cube and double click, before OrbitControls sees the events.
  let cubePointer: number | null = null;
  listen<PointerEvent>(
    container,
    "pointerdown",
    (ev) => {
      canvas.focus({ preventScroll: true });
      // A second finger on the cube belongs to a pinch.
      if (!ev.isPrimary || !onCube(ev)) return;
      ev.stopPropagation();
      cubePointer = ev.button === 0 ? ev.pointerId : null;
    },
    true,
  );
  listen<PointerEvent>(
    container,
    "pointerup",
    (ev) => {
      if (ev.pointerId !== cubePointer) return;
      cubePointer = null;
      ev.stopPropagation();
      const dir = cube?.hit(ev.clientX, ev.clientY, canvas.getBoundingClientRect());
      if (dir) setView(dir);
    },
    true,
  );
  listen<PointerEvent>(
    container,
    "pointermove",
    (ev) => {
      if (!cube || !model || ev.buttons || !ev.isPrimary) return;
      const on = cube.hover(ev.clientX, ev.clientY, canvas.getBoundingClientRect());
      if (onCube(ev)) {
        ev.stopPropagation();
        measure.clearHover();
        canvas.style.cursor = on ? "pointer" : "";
      }
    },
    true,
  );
  listen<PointerEvent>(container, "pointercancel", () => (cubePointer = null), true);
  listen<PointerEvent>(canvas, "pointerleave", () => cube?.clearHover());
  listen<MouseEvent>(canvas, "dblclick", (ev) => {
    if (!model || onCube(ev) || measure.picking) return;
    const h = measure.pickAt(ev.clientX, ev.clientY, "face");
    if (h?.pick.kind !== "face") return;
    const d = describe(h.pick);
    const n = d.type === "plane" ? d.normal : d.type === "cylinder" ? d.axis : undefined;
    if (!n) return;
    // Look onto the face from the side the camera is on.
    const toCam = camera.position.clone().sub(controls.target);
    const v = new THREE.Vector3(...n);
    if (v.dot(toCam) < 0) v.negate();
    setView(v.toArray() as Vec3, { fit: false });
  });

  // ---------- model state ----------
  const applyVisibility = () => {
    if (!model) return;
    for (const o of model.children) {
      const data = swMeshData(o);
      if (!data) continue;
      o.visible = data.componentId !== undefined ? !isComponentHidden(data.componentId, hidden, parents) : data.swMesh.visible !== false;
    }
    measure.pruneHidden();
    if (section.active) scheduleContours();
    requestRender();
  };

  const applyColors = () => {
    if (!model) return;
    applyPartColors(model, colorMode === "part" && result ? partColors(result.components, result.meshes) : null);
    requestRender();
  };

  /** Display mode, edges and selection; `plain` puts the model's own materials back. */
  const applyDisplayState = (plain = false) => {
    if (!model) return;
    applyDisplay(model, {
      mode: displayMode,
      edges: edgesVisible,
      background,
      ...(plain ? {} : { selected, selectedEdges }),
    });
    section.syncMaterials();
    requestRender();
  };

  const clearModel = () => {
    measure.reset();
    section.setModel(null);
    requestRender();
    if (!model) return;
    applyDisplayState(true);
    scene.remove(model);
    disposeObject(model);
    model = null;
  };

  const modelBox = (r: SwParseResult, group: THREE.Group): SwBox => {
    if (r.stats) return { min: [...r.stats.bboxMin], max: [...r.stats.bboxMax] };
    group.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(group);
    return { min: b.min.toArray() as Vec3, max: b.max.toArray() as Vec3 };
  };

  const fitModel = () => {
    const fit = fitBox();
    if (!fit) return;
    stopInertia();
    anim = null;
    camera.up.set(0, 1, 0);
    fitCamera(camera, fit, controls);
    requestRender();
  };

  return {
    renderer,
    scene,
    camera,
    controls,
    labelRenderer,
    setModel(next) {
      clearModel();
      // A frame still pending for the previous model must not fire for an empty scene.
      firstFramePending = false;
      result = next;
      box = null;
      sphere = null;
      selected = null;
      contourMs = undefined;
      triangles = next?.meshes.reduce((n, m) => n + m.indices.length / 3, 0) ?? 0;
      components = next?.components;
      parents = componentParents(components);
      hidden = new Set(initialHiddenComponents(next));
      if (!next?.meshes.length) return null;
      model = buildSwGroup(next.meshes);
      scene.add(model);
      model.updateMatrixWorld(true);
      box = modelBox(next, model);
      // Saved stats and geometry should agree; the depth range covers both.
      sphere = new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max))
        .union(visibleBox(model) ?? new THREE.Box3())
        .getBoundingSphere(new THREE.Sphere());
      applyColors();
      applyVisibility();
      section.setModel(model, box);
      applyDisplayState();
      if (section.active) scheduleContours();
      fitModel();
      firstFramePending = true;
      return model;
    },
    requestRender,
    resetView: fitModel,
    fitSelection(opts = {}) {
      if (!model) return;
      const ids = selected;
      const fit = (ids && visibleBox(model, (id) => id !== undefined && ids.has(id))) ?? fitBox();
      if (fit) moveCamera(camera.position.clone().sub(controls.target), fit, opts.animate);
    },
    setBackground(color) {
      background = color;
      renderer.setClearColor(color, 1);
      applyDisplayState();
      requestRender();
    },
    setDisplayMode(mode) {
      displayMode = mode;
      applyDisplayState();
    },
    setSelectedComponent(id) {
      selected = id === null ? null : new Set(componentSubtree(components, id));
      applyDisplayState();
    },
    async screenshot() {
      if (renderer.getContext().isContextLost()) throw new Error("screenshot: no WebGL context");
      measure.clearHover();
      if (contourDue) computeContours();
      renderScene();
      const image = composeScreenshot(canvas, labelRenderer.domElement);
      // Bring the cube back before the browser shows the frame without it.
      frames.flush(performance.now());
      return canvasPng(image);
    },
    setEdgesVisible(visible) {
      edgesVisible = visible;
      applyDisplayState();
    },
    setComponentVisible(id, visible) {
      hidden = new Set(setComponentHidden(components, [...hidden], id, visible));
      applyVisibility();
    },
    setHiddenComponents(ids) {
      hidden = new Set(ids);
      applyVisibility();
    },
    getHiddenComponents: () => [...hidden],
    setColorMode(mode) {
      colorMode = mode;
      applyColors();
    },
    setSection(spec) {
      section.set(spec);
      measure.clearSelection();
      scheduleContours();
    },
    getSection: () => section.current,
    getBox: () => (box ? { min: [...box.min], max: [...box.max] } : null),
    async pickSectionTarget(kind) {
      for (;;) {
        const pick = await measure.waitForSectionPick(kind);
        if (!pick || !model) return null;
        const viewDir = camera.position.clone().sub(controls.target).normalize().toArray() as Vec3;
        const spec = sectionFromDescription(describe(pick), kind, { box: box ?? undefined, viewDir });
        if (spec) return spec;
      }
    },
    cancelSectionPick() {
      measure.cancelSectionPick();
    },
    setMeasureMode(mode) {
      measure.setMode(mode);
    },
    getMeasurement: () => measure.measurement,
    pinMeasurement: () => measure.pin(),
    removePinnedMeasurement(id) {
      measure.removePin(id);
    },
    getPinnedMeasurements: () => measure.pinList,
    clearMeasurements() {
      measure.clearSelection();
      measure.clearPins();
    },
    clearSelection() {
      measure.clearSelection();
    },
    setMeasureFormatter(format) {
      measure.format = format ?? ((item) => formatDimensionDefault(item));
      measure.refresh();
    },
    setView,
    setViewCube(visible, labels, colors) {
      cube?.dispose();
      if (labels) cubeLabels = labels;
      if (colors) cubeColors = colors;
      cube = visible ? makeCube() : null;
      requestRender();
    },
    dispose() {
      observer.disconnect();
      frames.dispose();
      clearTimeout(contourTimer);
      for (const f of cleanup) f();
      clearModel();
      selectedEdges.dispose();
      measure.dispose();
      section.dispose();
      cube?.dispose();
      cube = null;
      controls.dispose();
      labelRenderer.domElement.remove();
      if (restorePosition !== undefined) container.style.position = restorePosition;
      renderer.dispose();
      // Browsers cap live WebGL contexts (Safari especially); free ours right away.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
};
