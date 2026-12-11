// Component tree helpers shared by the viewer and the React tree: visibility of
// instances and their sub-trees, and one colour per part file. Pure data, no three.js.

import type { Rgb, SwComponentNode, SwMesh, SwParseResult } from "../types.ts";

/** Pastel palette for the per-part colour mode (from MeKo's CAD-Viewer-Projekt). */
export const PART_PALETTE: readonly Rgb[] = [0xc3ccd8, 0xd8cdb8, 0xb9d3c4, 0xd6bfc9, 0xc0c8e4, 0xe0d2a8, 0xb8d6d9, 0xcfc3e0].map(
  (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255] as Rgb,
);

/** Every node of the tree, depth first, parents before children. */
export const flattenComponents = (nodes: readonly SwComponentNode[] = []): SwComponentNode[] => {
  const out: SwComponentNode[] = [];
  const walk = (list: readonly SwComponentNode[]) => {
    for (const n of list) {
      out.push(n);
      walk(n.children);
    }
  };
  walk(nodes);
  return out;
};

/** Map from node id to its parent id (roots are absent). */
export const componentParents = (nodes: readonly SwComponentNode[] = []): Map<string, string> => {
  const parents = new Map<string, string>();
  for (const n of flattenComponents(nodes)) for (const c of n.children) parents.set(c.id, n.id);
  return parents;
};

/** Ids of the nodes around `id`, its parent first. */
const ancestors = (id: string, parents: ReadonlyMap<string, string>): string[] => {
  const out: string[] = [];
  for (let cur = parents.get(id); cur !== undefined; cur = parents.get(cur)) out.push(cur);
  return out;
};

/** `id` and the ids of all its descendants. Unknown ids return just `[id]`. */
export const componentSubtree = (nodes: readonly SwComponentNode[] = [], id: string): string[] => {
  const node = flattenComponents(nodes).find((n) => n.id === id);
  return node ? flattenComponents([node]).map((n) => n.id) : [id];
};

/**
 * Hidden component ids right after loading: nodes SolidWorks saved as hidden (their
 * children inherit it) and meshes saved with `visible: false`.
 */
export const initialHiddenComponents = (result: Pick<SwParseResult, "components" | "meshes"> | null | undefined): string[] => {
  if (!result) return [];
  const hidden = new Set<string>();
  for (const n of flattenComponents(result.components)) {
    if (n.hidden) for (const id of componentSubtree([n], n.id)) hidden.add(id);
  }
  for (const m of result.meshes) if (m.visible === false && m.componentId) hidden.add(m.componentId);
  return [...hidden];
};

/**
 * Returns the new hidden list after showing or hiding `id` together with its sub-tree.
 * Showing a component inside a hidden sub-assembly also shows the sub-assemblies around
 * it; everything else in them stays hidden.
 */
export const setComponentHidden = (
  nodes: readonly SwComponentNode[] | undefined,
  hidden: readonly string[],
  id: string,
  visible: boolean,
): string[] => {
  const next = new Set(hidden);
  if (visible) {
    // Ancestors from the topmost hidden one down hide their other children instead.
    const byId = new Map(flattenComponents(nodes).map((n) => [n.id, n]));
    const path = ancestors(id, componentParents(nodes));
    const top = path.map((a) => next.has(a)).lastIndexOf(true);
    for (const [i, a] of path.slice(0, top + 1).entries()) {
      const onPath = i ? path[i - 1] : id;
      for (const c of byId.get(a)!.children) {
        if (c.id !== onPath) for (const n of flattenComponents([c])) next.add(n.id);
      }
      next.delete(a);
    }
  }
  for (const x of componentSubtree(nodes, id)) {
    if (visible) next.delete(x);
    else next.add(x);
  }
  return [...next];
};

/**
 * `node` and what is inside it, without the sub-trees saved as hidden. All of it when
 * `node` is saved as hidden itself: what is in it is then marked hidden too.
 */
const flattenVisible = (node: SwComponentNode): SwComponentNode[] => {
  const out: SwComponentNode[] = [];
  const walk = (n: SwComponentNode) => {
    out.push(n);
    for (const c of n.children) if (node.hidden || !c.hidden) walk(c);
  };
  walk(node);
  return out;
};

/**
 * Hidden list that leaves only `ids` (each with its sub-tree) visible. What SolidWorks
 * saved as hidden inside one of them stays hidden, unless nothing else is in it. Pass the
 * meshes to cover parts without a node too (drawings give them an id of their own). Ids
 * that are unknown or suppressed have nothing to show; when no other is left, nothing is
 * hidden.
 */
export const isolateComponents = (
  nodes: readonly SwComponentNode[] | undefined,
  ids: readonly string[],
  meshes: readonly Pick<SwMesh, "componentId">[] = [],
): string[] => {
  const all = flattenComponents(nodes);
  const byId = new Map(all.map((n) => [n.id, n]));
  // Suppressed nodes have no geometry, so they need no hiding either.
  const candidates = new Set(all.filter((n) => !n.suppressed).map((n) => n.id));
  for (const m of meshes) if (m.componentId && !byId.has(m.componentId)) candidates.add(m.componentId);
  const parents = componentParents(nodes);
  const keep = new Set<string>();
  for (const id of ids) {
    if (!candidates.has(id)) continue;
    for (const x of ancestors(id, parents)) keep.add(x);
    const node = byId.get(id);
    const inside = node ? flattenComponents([node]) : [];
    const visible = node ? flattenVisible(node) : [];
    const shown = visible.some((n) => n.kind === "part" && !n.suppressed) ? visible : inside;
    keep.add(id);
    for (const n of shown) keep.add(n.id);
  }
  return keep.size ? [...candidates].filter((id) => !keep.has(id)) : [];
};

/** true when `id` or one of its ancestors is hidden. */
export const isComponentHidden = (id: string | undefined, hidden: ReadonlySet<string>, parents: ReadonlyMap<string, string>) => {
  for (let cur = id; cur !== undefined; cur = parents.get(cur)) if (hidden.has(cur)) return true;
  return false;
};

const fileKey = (node: SwComponentNode | undefined, fallback: string) => {
  const path = node?.path?.replace(/\\/g, "/");
  if (path) return path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  // `Würfel-1` and `Würfel-2` are instances of the same file.
  return (node?.name ?? fallback).replace(/-\d+(#\d+)?$/, "").toLowerCase();
};

/**
 * One palette colour per part file, keyed by component id: instances of the same file
 * share a colour. Covers every part node of the tree and every mesh `componentId`
 * (drawings give cached parts without an instance their path stem as id).
 */
export const partColors = (
  components: readonly SwComponentNode[] | undefined,
  meshes: readonly Pick<SwMesh, "componentId">[] = [],
): Map<string, Rgb> => {
  const byFile = new Map<string, number>();
  const out = new Map<string, Rgb>();
  const assign = (id: string, node: SwComponentNode | undefined) => {
    if (out.has(id)) return;
    const key = fileKey(node, id);
    if (!byFile.has(key)) byFile.set(key, byFile.size);
    out.set(id, PART_PALETTE[byFile.get(key)! % PART_PALETTE.length]);
  };
  const nodes = flattenComponents(components);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) if (n.kind === "part") assign(n.id, n);
  for (const m of meshes) if (m.componentId) assign(m.componentId, byId.get(m.componentId));
  return out;
};

/** CSS colour string for an 0..1 RGB triple. */
export const rgbCss = (c: Rgb) => `rgb(${c.map((x) => Math.round(x * 255)).join(" ")})`;
