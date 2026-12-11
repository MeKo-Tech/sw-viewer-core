// UI texts of the React building blocks. Components have no built-in strings: each takes
// a `labels` prop that is merged over the English defaults, so apps translate by passing
// their own objects, e.g. the ready-made sets of `../labels`. Pure data, no React.

import type { SwMeasureKind, SwMeasureUnit, SwShape } from "../geometry/measure.ts";
import { swLabelsEn } from "../labels/en.ts";
import type { SwMeasureMode, SwSnapKind } from "../three/measureModel.ts";
import type { SwAxis } from "../three/section.ts";
import type { SwStandardView, SwViewCubeLabels } from "../three/viewCube.ts";
import type { SwDisplayMode, SwDocumentKind, SwFaceInfo, SwIssueCode, SwIssueParams } from "../types.ts";

export interface SwToolbarLabels {
  /** aria-label of the toolbar. */
  toolbar: string;
  edges: string;
  /** Caption of the measure mode group. */
  measure: string;
  measureModes: Record<SwMeasureMode, string>;
  /** Tooltips of the measure modes. */
  measureModeHints: Record<SwMeasureMode, string>;
  measureOff: string;
  section: string;
  sectionOff: string;
  sectionAxis: Record<SwAxis, string>;
  sectionThroughAxis: string;
  sectionOnFace: string;
  /** Shown while waiting for the click that places the section. */
  sectionPickHint: Record<"face" | "cylinder", string>;
  cancel: string;
  sectionFlip: string;
  sectionOffset: string;
  sectionAngle: string;
  sectionContour: string;
  views: string;
  viewNames: Record<SwStandardView, string>;
  resetView: string;
  colorByPart: string;
  /** Caption of the display mode group. */
  displayMode: string;
  displayModes: Record<SwDisplayMode, string>;
  /** Fits the view to the selected component. */
  fitSelection: string;
  /** Hides everything but the selected component. */
  isolate: string;
  /** Shows every component again. */
  showAll: string;
  screenshot: string;
  fullscreen: string;
  exitFullscreen: string;
  /** Units after the section slider values. */
  units: { length: string; angle: string };
}

export const defaultToolbarLabels: SwToolbarLabels = swLabelsEn.toolbar;

export interface SwComponentTreeLabels {
  title: string;
  /** Summary under the title. */
  count: (parts: number, assemblies: number) => string;
  suppressed: string;
  /** aria-label of a node's checkbox. */
  toggle: (name: string) => string;
  showAll: string;
  /** Placeholder and aria-label of the search field. */
  search: string;
  noMatches: string;
  /** aria-label of the button that hides everything but this component. */
  isolate: (name: string) => string;
  /** aria-label of the button that opens a collapsed sub-assembly. */
  expand: (name: string) => string;
  /** aria-label of the button that collapses an open sub-assembly. */
  collapse: (name: string) => string;
}

export const defaultComponentTreeLabels: SwComponentTreeLabels = swLabelsEn.tree;

export interface SwInfoPanelLabels {
  title: string;
  file: string;
  kind: string;
  kinds: Record<SwDocumentKind, string>;
  size: string;
  volume: string;
  area: string;
  density: string;
  mass: string;
  faces: string;
  faceTypes: Record<SwFaceInfo["type"], string>;
  version: string;
  properties: string;
  configuration: string;
  material: string;
  /** Values SolidWorks saved, next to the approximate `volume`, `area` and `mass`. */
  volumeExact: string;
  areaExact: string;
  massExact: string;
  centerOfMass: string;
  features: string;
  /** Text per issue found in the file; call it with `issue.params ?? {}`. */
  issues: Record<SwIssueCode, (params: SwIssueParams) => string>;
  /** Footnote on approximate values. */
  approxNote: string;
  /** Footnote on a mass calculated from the volume SolidWorks saved. */
  massNote: string;
  /** Footnote on the mass properties SolidWorks saved. */
  exactNote: string;
  /** Button that shows the rest of a long list. */
  more: (n: number) => string;
  /** Units: size in `length`, surface area in `area`, volume, mass, density. */
  units: { length: string; area: string; volume: string; mass: string; density: string };
}

export const defaultInfoPanelLabels: SwInfoPanelLabels = swLabelsEn.info;

export interface SwMeasurePanelLabels {
  title: string;
  /** Hint without a selection, per mode, and `off` while measuring is off. */
  hints: Record<SwMeasureMode | "off", string>;
  pin: string;
  pinned: string;
  noPins: string;
  remove: (id: number) => string;
  clear: string;
  component: string;
  /** Row label of the feature that made the picked face. */
  feature: string;
  snap: string;
  snapKinds: Record<SwSnapKind, string>;
  element: (index: number) => string;
  /** Row label per measured value kind (`SwMeasureItem.kind`). */
  items: Record<SwMeasureKind, string>;
  /** Title per picked element shape (`SwDescription.shape`). */
  shapes: Record<SwShape, string>;
  /** Unit texts after the values (`°` follows the number without a space). */
  units: Record<SwMeasureUnit, string>;
}

export const defaultMeasurePanelLabels: SwMeasurePanelLabels = swLabelsEn.measure;

export interface SwSheetsLabels {
  title: string;
  model: string;
  /** Name of a sheet saved without one, by its 1-based number. */
  sheetFallback: (n: number) => string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
}

export const defaultSheetsLabels: SwSheetsLabels = swLabelsEn.sheets;

/** Display name of the sheet at `index`: its saved name, or `sheetFallback(index + 1)`. */
export const sheetName = (labels: Pick<SwSheetsLabels, "sheetFallback">, name: string | undefined, index: number) =>
  name?.trim() ? name : labels.sheetFallback(index + 1);

/**
 * Every text of `SwViewerPanel`. The prop takes a `DeepPartial` of it; an app that
 * builds a complete `SwViewerPanelLabels` gets a type error for every text a newer
 * version adds, instead of English on screen.
 */
export interface SwViewerPanelLabels {
  toolbar: SwToolbarLabels;
  tree: SwComponentTreeLabels;
  info: SwInfoPanelLabels;
  measure: SwMeasurePanelLabels;
  sheets: SwSheetsLabels;
  viewCube: SwViewCubeLabels;
  /** Status while parsing `source`; never shown when the app passes `result`. */
  loading?: string;
  /** Status when parsing `source` failed; never shown when the app passes `result`. */
  error?: (error: Error) => string;
  /** Shown when the file has neither mesh nor thumbnail. */
  empty: string;
  /** Shown over the embedded thumbnail when the model itself cannot be shown. */
  previewOnly: string;
  /** Tooltip and accessible name of the side bar toggle. */
  sidebarShow: string;
  sidebarHide: string;
}

export const defaultViewerPanelLabels: SwViewerPanelLabels = swLabelsEn;

const isPlainObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;

/**
 * Merges partial labels over defaults. Nested records (e.g. `measureModes`) are merged
 * key by key, so `{ measureModes: { auto: "Automatisch" } }` keeps the other modes.
 */
export const mergeLabels = <T extends object>(defaults: T, partial?: DeepPartial<T> | null): T => {
  if (!partial) return defaults;
  const out: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  for (const [k, v] of Object.entries(partial)) {
    if (v === undefined) continue;
    const d = (defaults as Record<string, unknown>)[k];
    out[k] = isPlainObject(d) && isPlainObject(v) ? mergeLabels(d, v as DeepPartial<typeof d>) : v;
  }
  return out as T;
};

/** Partial labels, also inside nested records. Functions stay whole. */
export type DeepPartial<T> = {
  [K in keyof T]?: NonNullable<T[K]> extends (...args: never[]) => unknown
    ? T[K]
    : NonNullable<T[K]> extends object
      ? DeepPartial<NonNullable<T[K]>>
      : T[K];
};
