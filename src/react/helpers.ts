// Pure helpers behind the React building blocks (no React, testable in Node).

import { flattenComponents } from "../three/components.ts";
import type { SwPreviewImage } from "../preview.ts";
import type { SwComponentNode, SwFaceInfo, SwFeature, SwMesh, SwModelStats, SwParseResult } from "../types.ts";

/** Model extent along x, y and z in mm. */
export const modelSize = (stats: Pick<SwModelStats, "bboxMin" | "bboxMax">): [number, number, number] => [
  stats.bboxMax[0] - stats.bboxMin[0],
  stats.bboxMax[1] - stats.bboxMin[1],
  stats.bboxMax[2] - stats.bboxMin[2],
];

/** Mass in g from a volume in mm³ and a density in g/cm³. */
export const massGrams = (volumeMm3: number, densityGPerCm3: number) => (volumeMm3 / 1000) * densityGPerCm3;

/** A decimal number for an input field, with the locale's decimal separator and no grouping. */
export const formatDecimal = (x: number, locale?: string, maximumFractionDigits = 6) =>
  x.toLocaleString(locale ?? "en-US", { maximumFractionDigits, useGrouping: false });

/** Parses a density typed with a decimal point or comma; NaN when it is no number. */
export const parseDecimal = (text: string) => {
  const t = text.trim().replace(",", ".");
  return t === "" ? Number.NaN : Number(t);
};

/** Number of faces per surface type over all meshes (assembly instances counted each). */
export const faceTypeCounts = (meshes: readonly Pick<SwMesh, "faces">[]): Partial<Record<SwFaceInfo["type"], number>> => {
  const out: Partial<Record<SwFaceInfo["type"], number>> = {};
  for (const m of meshes) for (const f of m.faces ?? []) out[f.type] = (out[f.type] ?? 0) + 1;
  return out;
};

/** Parts and sub-assemblies in a component tree. */
export const countComponents = (nodes: readonly SwComponentNode[] | undefined) => {
  let parts = 0;
  let assemblies = 0;
  for (const n of flattenComponents(nodes)) {
    if (n.kind === "assembly") assemblies++;
    else parts++;
  }
  return { parts, assemblies };
};

/** Slider step for a range: about 2000 steps. */
export const sliderStep = (lo: number, hi: number) => (hi - lo) / 2000 || 0.01;

/**
 * SolidWorks' own `SW-*` properties worth showing, in English, German and Spanish. All
 * others are internals, e.g. the folder on the author's disk or the saved mass values.
 */
const USEFUL_SW =
  /^(author|autor|title|titel|título|subject|betreff|asunto|comments?|anmerkungen|comentarios|keywords|stichw.*|palabras clave|revisi.*|(bom )?part number|teilenummer|sheet scale|blattmaßstab|escala de (la )?hoja|created .*|erstell.*|last saved .*|.*speicher.*|.*guardad.*)$/i;
/** SolidWorks' text for a part without a material, e.g. `Material <not specified>`. */
const NO_VALUE = /^(mat\p{L}*\s*)?<\p{L}[\p{L}\s]*>$/iu;
/** The mass as a property, saved as a bare number in whatever unit the document uses. */
const MASS_NAME = /^(weight|mass|gewicht|masse|peso|masa)$/i;
const BARE_NUMBER = /^[\d.,\s]+$/;
const TECHNICAL = /^(SW_|Is(CPReArch|HideShow|Tray)|V_WorldOrientation$|Component Type$|Assembly type$|Aktive Blatt)/;
const isUseful = (name: string) => (name.startsWith("SW-") ? USEFUL_SW.test(name.slice(3).trim()) : !TECHNICAL.test(name));

const ISO_DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/;

/** An ISO date or time in the locale's format; any other text as it is. */
export const formatDateValue = (value: string, locale = "en-US") => {
  const m = ISO_DATE.exec(value.trim());
  const date = m ? new Date(value.trim()) : null;
  if (!m || !date || Number.isNaN(date.getTime())) return value;
  return m[1]
    ? date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
    : date.toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });
};

/**
 * Properties to show as sorted [name, value] rows: without empty values, SolidWorks
 * internals, placeholders, and `SW-*` copies of a value that is listed anyway. With
 * `massShown` also without a mass that has no unit.
 */
export const propertyRows = (props: Record<string, string> | undefined, locale?: string, massShown = false): [string, string][] => {
  const all = Object.entries(props ?? {}).filter(([k, v]) => {
    const value = v.trim();
    if (value === "" || !isUseful(k) || NO_VALUE.test(value)) return false;
    return !(massShown && MASS_NAME.test(k.trim()) && BARE_NUMBER.test(value));
  });
  const plain = all.filter(([k]) => !k.startsWith("SW-"));
  const names = new Set(plain.map(([k]) => k));
  const values = new Set(plain.map(([, v]) => v.trim()));
  // core.xml has the same two dates in ISO form.
  const sameDate = (k: string) => (names.has("created") && /created date|erstell.*datum/i.test(k)) || (names.has("modified") && /saved date|datum der letzten/i.test(k));
  return [...plain, ...all.filter(([k, v]) => k.startsWith("SW-") && !values.has(v.trim()) && !sameDate(k))]
    .map(([k, v]): [string, string] => [k.replace(/^SW-\s*/, ""), formatDateValue(v, locale)])
    .sort(([a], [b]) => a.localeCompare(b));
};

/** Text folded for searching: without case and diacritics. */
export const foldText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ß", "ss");

/** One line of the component tree. */
export interface SwTreeRow {
  node: SwComponentNode;
  depth: number;
  /** Position among the shown siblings (1-based) and their number. */
  pos: number;
  size: number;
  /** Open or collapsed; undefined for a node with nothing to open. */
  open?: boolean;
  /** Shown only because something inside it matches the search. */
  context?: boolean;
}

/** The tree's visible lines: what is open, or with a search text every match with the nodes around it. */
export const treeRows = (nodes: readonly SwComponentNode[], isOpen: (id: string) => boolean, search = ""): SwTreeRow[] => {
  const terms = foldText(search).split(/\s+/).filter(Boolean);
  const out: SwTreeRow[] = [];
  if (!terms.length) {
    const walk = (list: readonly SwComponentNode[], depth: number) =>
      list.forEach((node, i) => {
        const open = node.children.length ? isOpen(node.id) : undefined;
        out.push({ node, depth, pos: i + 1, size: list.length, open });
        if (open) walk(node.children, depth + 1);
      });
    walk(nodes, 0);
    return out;
  }
  /** Appends the rows of `list` and returns whether there were any. */
  const walk = (list: readonly SwComponentNode[], depth: number): boolean => {
    const added: SwTreeRow[] = [];
    for (const node of list) {
      const name = foldText(node.name);
      const row: SwTreeRow = { node, depth, pos: added.length + 1, size: 0, context: !terms.every((t) => name.includes(t)) };
      out.push(row);
      if (walk(node.children, depth + 1)) row.open = true;
      else if (row.context) out.pop();
      if (row.open || !row.context) added.push(row);
    }
    for (const r of added) r.size = added.length;
    return added.length > 0;
  };
  walk(nodes, 0);
  return out;
};

/** One line of the feature list. */
export interface SwFeatureRow {
  feature: SwFeature;
  depth: number;
}

/** Deeper features are listed at this level. A file can nest them without limit. */
const MAX_FEATURE_DEPTH = 64;

/** Features in tree order, each followed by the ones it contains. */
export const featureRows = (features: readonly SwFeature[] | undefined = []): SwFeatureRow[] => {
  const byId = new Map(features.map((f) => [f.id, f]));
  const inner = new Set(features.flatMap((f) => f.children));
  const seen = new Set<number>();
  const out: SwFeatureRow[] = [];
  // Not recursive: a long chain would overflow the stack.
  const add = (top: SwFeature) => {
    const stack: SwFeatureRow[] = [{ feature: top, depth: 0 }];
    for (let row = stack.pop(); row; row = stack.pop()) {
      const { feature, depth } = row;
      if (seen.has(feature.id)) continue;
      seen.add(feature.id);
      out.push(row);
      for (let i = feature.children.length - 1; i >= 0; i--) {
        const child = byId.get(feature.children[i]);
        if (child && !seen.has(child.id)) stack.push({ feature: child, depth: Math.min(depth + 1, MAX_FEATURE_DEPTH) });
      }
    }
  };
  for (const f of features) if (!inner.has(f.id)) add(f);
  // Whatever is left sits in a cycle.
  for (const f of features) add(f);
  return out;
};

/** Keeps the arrow keys of a field from surrounding dialogs that page on them. */
export const stopArrowKeys = (e: { key: string; stopPropagation: () => void }) => {
  if (e.key.startsWith("Arrow")) e.stopPropagation();
};

/** Effect key of a section spec: equal specs give equal keys, whatever their identity. */
export const sectionKey = (section: unknown) => JSON.stringify(section ?? null);

/** Effect key of an id list: the same ids in any order and any array give the same key. */
export const idSetKey = (ids: readonly string[] | undefined) => (ids ? JSON.stringify([...new Set(ids)].sort()) : null);

/** Joins class names, skipping falsy ones. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/**
 * What `<SwViewer>` shows in place of the model: the thumbnail of a file without one, of
 * a model that cannot be drawn (`failed`: no WebGL), or of a file that failed to parse
 * (`parsePreview`).
 */
export const viewerPreview = (
  result: SwParseResult | null,
  failed: boolean,
  parsePreview?: SwPreviewImage
): SwPreviewImage | null => {
  if (!result) return parsePreview ?? null;
  if (!result.preview?.length || (result.meshes.length && !failed)) return null;
  return { bytes: result.preview, type: (result.previewType ?? "image/png") as SwPreviewImage["type"] };
};
