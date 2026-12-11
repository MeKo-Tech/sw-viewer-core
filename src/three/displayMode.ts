// How the model is drawn: shaded, see-through or edges only, plus the tint of the
// selected component. Works on the materials `buildSwGroup` made (one per mesh, so
// shared geometry is no problem) and leaves colours and clipping planes alone.

import * as THREE from "three";
import type { SwDisplayMode } from "../types.ts";
import { EDGE_COLOR, type SwEdgeUserData, swMeshData } from "./scene.ts";

/** Edge colour where the edges stand on the background, when that is dark. */
export const EDGE_COLOR_ON_DARK = 0xb8c2d0;
/** Tint of the selected component. */
export const SELECTED_COLOR = 0x3d8bfd;
const XRAY_OPACITY = 0.25;

export interface SwFaceStyle {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  colorWrite: boolean;
}

/**
 * Face material settings. `wireframe` still writes depth, so hidden lines stay hidden;
 * a mesh without edges (over the analysis budget) is drawn see-through instead of not
 * at all.
 */
export const faceStyle = (mode: SwDisplayMode, hasEdges: boolean): SwFaceStyle => {
  const glass = mode === "xray" || (mode === "wireframe" && !hasEdges);
  return {
    transparent: glass,
    opacity: glass ? XRAY_OPACITY : 1,
    depthWrite: mode !== "xray",
    colorWrite: mode !== "wireframe" || !hasEdges,
  };
};

/** Whether edges are drawn; `wireframe` ignores the edges toggle. */
export const edgesShown = (mode: SwDisplayMode, edges: boolean) => edges || mode === "wireframe";

/** Base edge colour: light for see-through and edge-only display on a dark background. */
export const edgeColor = (mode: SwDisplayMode, background: THREE.ColorRepresentation) => {
  if (mode === "shaded") return EDGE_COLOR;
  const c = new THREE.Color(background);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.15 ? EDGE_COLOR_ON_DARK : EDGE_COLOR;
};

export interface SwDisplayState {
  mode: SwDisplayMode;
  /** The edges toggle. */
  edges: boolean;
  /** Component ids of the selected sub-tree. */
  selected?: ReadonlySet<string> | null;
  background?: THREE.ColorRepresentation;
  /** Edge material of selected meshes; owned by the caller. Without it their edges keep their colour. */
  selectedEdges?: THREE.LineBasicMaterial;
}

type EdgeData = SwEdgeUserData & { baseMaterial?: THREE.LineBasicMaterial };

/**
 * Applies the display state to a group built by `buildSwGroup`. Idempotent. Call it
 * without `selected` before disposing the group, so the model's own edge material is
 * back in place. Sections need `SwSectionView.syncMaterials` afterwards.
 */
export const applyDisplay = (group: THREE.Object3D, state: SwDisplayState) => {
  const shown = edgesShown(state.mode, state.edges);
  const color = edgeColor(state.mode, state.background ?? 0xffffff);
  for (const o of group.children) {
    const data = swMeshData(o);
    if (!data || !(o instanceof THREE.Mesh)) continue;
    const mat = o.material as THREE.MeshPhongMaterial;
    const lines = data.edgeLines;
    const selected = data.componentId !== undefined && !!state.selected?.has(data.componentId);
    const style = faceStyle(state.mode, !!lines);
    // Opaque programs ignore the opacity.
    if (mat.transparent !== style.transparent) mat.needsUpdate = true;
    Object.assign(mat, style);
    // One pass: two would recompile the double-sided material on every frame.
    mat.forceSinglePass = true;
    mat.emissive.set(selected ? SELECTED_COLOR : 0);
    mat.emissiveIntensity = selected ? 0.35 : 1;
    if (!lines) continue;
    const ud = lines.userData as EdgeData;
    ud.baseMaterial ??= lines.material as THREE.LineBasicMaterial;
    ud.baseMaterial.color.set(color);
    lines.material = (selected && state.selectedEdges) || ud.baseMaterial;
    lines.visible = shown;
  }
};
