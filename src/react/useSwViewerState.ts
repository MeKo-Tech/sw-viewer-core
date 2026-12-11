// The state behind SwViewerPanel as a hook, for apps that lay out the building blocks
// themselves: viewer toggles, section picking, hidden and selected components,
// measurement, pins, the selected drawing sheet and the first-frame flag, reset for every
// new result, plus ready-made props for <SwViewer>, <SwToolbar>, <SwSheets>,
// <SwSheetView>, <SwComponentTree> and <SwMeasurePanel>.

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SwMeasureItem } from "../geometry/measure.ts";
import { imageSize, type SwPreviewImage } from "../preview.ts";
import { flattenComponents, initialHiddenComponents, isolateComponents } from "../three/components.ts";
import type { SwPinnedMeasurement } from "../three/measure.ts";
import { formatDimension as formatDimensionDefault, type SwMeasureMode, type SwMeasurement } from "../three/measureModel.ts";
import type { SwBox, SwSectionSpec } from "../three/section.ts";
import type { SwColorMode, SwViewer as SwViewerInstance } from "../three/viewer.ts";
import type { SwDisplayMode, SwParseResult, SwSheet } from "../types.ts";
import type { SwViewerAction, SwViewerActionType, SwViewerActionVia } from "./actions.ts";
import type { SwComponentTreeProps } from "./SwComponentTree.tsx";
import type { SwShortcut } from "./shortcuts.ts";
import type { SwMeasurePanelProps } from "./SwMeasurePanel.tsx";
import { type SwSheetViewProps, useSheetUrls } from "./SwSheets.tsx";
import type { SwToolbarProps } from "./SwToolbar.tsx";
import type { SwViewerProps } from "./SwViewer.tsx";
import { useImageUrl } from "./useImageUrl.ts";

export interface UseSwViewerStateOptions {
  /** Measure mode on load (default "auto"; null: off, e.g. on touch screens). */
  defaultMeasureMode?: SwMeasureMode | null;
  /** Edges on load (default true). */
  defaultEdges?: boolean;
  /** Colour mode on load (default "file"). */
  defaultColorMode?: SwColorMode;
  /** Number locale of the dimension labels and the toolbar, e.g. `de-DE`. */
  locale?: string;
  /** Text of dimension labels (default `formatDimension` with `locale`). */
  formatDimension?: (item: SwMeasureItem) => string;
  onMeasure?: (measurement: SwMeasurement | null) => void;
  onReady?: (viewer: SwViewerInstance | null) => void;
  onFirstFrame?: () => void;
  /** The 3D view could not start (no WebGL). */
  onError?: (error: Error) => void;
  /** What the user does, for usage analytics; not called for changes the app makes. */
  onAction?: (action: SwViewerAction) => void;
}

/**
 * Props for `<SwViewer>`; add your own (`viewCube`, `background`, …). Handlers such as
 * `onError` go into the hook's options: next to these props they would replace the hook's.
 */
export type SwViewerStateViewerProps = Required<
  Pick<
    SwViewerProps,
    | "edges"
    | "colorMode"
    | "displayMode"
    | "section"
    | "measureMode"
    | "hiddenComponents"
    | "selectedComponent"
    | "onComponentPick"
    | "formatDimension"
    | "onMeasure"
    | "onPinsChange"
    | "onReady"
    | "onFirstFrame"
    | "onFailed"
    | "onError"
  >
> & { result: SwParseResult | null };

/** Props for `<SwToolbar>`: a group's handler is unset while it does not apply (no model, or a sheet is shown). */
export type SwViewerStateToolbarProps = Pick<
  SwToolbarProps,
  | "edges"
  | "onEdgesChange"
  | "colorMode"
  | "onColorModeChange"
  | "displayMode"
  | "onDisplayModeChange"
  | "measureMode"
  | "onMeasureModeChange"
  | "section"
  | "onSectionChange"
  | "box"
  | "onPickSection"
  | "sectionPicking"
  | "onCancelPick"
  | "sectionOpen"
  | "onSectionOpenChange"
  | "hasSelection"
  | "onFitSelection"
  | "onIsolate"
  | "hasHidden"
  | "onShowAll"
  | "onView"
  | "onResetView"
  | "locale"
>;

/** Props for `<SwSheets>`. */
export interface SwViewerStateSheetsProps {
  sheets: readonly SwSheet[];
  urls: readonly string[];
  selected: number | null;
  onSelect: (index: number | null) => void;
  hasModel: boolean;
}

/** Props for `<SwSheetView>`. */
export interface SwViewerStateSheetViewProps {
  sheets: readonly SwSheet[];
  urls: readonly string[];
  index: number;
  onZoom: NonNullable<SwSheetViewProps["onZoom"]>;
  /** Set while there is another image to fall back to. */
  onError?: SwSheetViewProps["onError"];
}

export interface SwViewerState {
  /** The viewer instance (set through `viewerProps.onReady`). */
  viewerRef: RefObject<SwViewerInstance | null>;
  /** The result has display meshes. */
  hasModel: boolean;
  /** The 3D model is on screen: it has meshes and no sheet is shown. Gates the 3D tools. */
  modelTools: boolean;
  /**
   * The first frame of the current result was drawn, or it has nothing to draw (sheets
   * or thumbnail only). False while there is no result, and when WebGL failed.
   */
  ready: boolean;
  /**
   * The 3D view could not start (no WebGL). Don't wait for `ready` then: a drawing's sheets
   * are shown, or else `preview`.
   */
  failed: boolean;
  /** Why the 3D view could not start. */
  error: Error | null;
  /** The embedded thumbnail, when it is all there is to show of the file. */
  preview: SwPreviewImage | null;
  edges: boolean;
  setEdges: (edges: boolean) => void;
  colorMode: SwColorMode;
  setColorMode: (mode: SwColorMode) => void;
  displayMode: SwDisplayMode;
  setDisplayMode: (mode: SwDisplayMode) => void;
  measureMode: SwMeasureMode | null;
  setMeasureMode: (mode: SwMeasureMode | null) => void;
  section: SwSectionSpec | null;
  setSection: (section: SwSectionSpec | null) => void;
  /** The toolbar's section menu is open. */
  sectionOpen: boolean;
  setSectionOpen: (open: boolean) => void;
  /** Set while the viewer waits for the click that places a section. */
  picking: "face" | "cylinder" | null;
  /** Waits for a click on a face or a cylinder and applies the section it gives. */
  pickSection: (kind: "face" | "cylinder") => void;
  cancelPick: () => void;
  hidden: readonly string[];
  setHidden: (ids: string[]) => void;
  /** Selected component, highlighted in the model and the tree. */
  selectedComponent: string | null;
  setSelectedComponent: (id: string | null) => void;
  /** Hides everything but a component. Does nothing for one with nothing to show. */
  isolate: (id: string) => void;
  /** Shows every component, also those saved as hidden. */
  showAll: () => void;
  measurement: SwMeasurement | null;
  pins: readonly SwPinnedMeasurement[];
  /** Selected sheet index, or null for the 3D model. */
  sheet: number | null;
  setSheet: (index: number | null) => void;
  /** Object URLs of the sheet images. */
  sheetUrls: readonly string[];
  /** Model box from `result.stats`, for the section slider. */
  box: SwBox | null;
  /** PNG of the 3D view. Rejects without a viewer. */
  screenshot: () => Promise<Blob>;
  /** Runs a keyboard shortcut (see `shortcutOf`); false when it does not apply, as "search" never does here. */
  runShortcut: (shortcut: SwShortcut) => boolean;
  viewerProps: SwViewerStateViewerProps;
  toolbarProps: SwViewerStateToolbarProps;
  /** Null without sheets. */
  sheetsProps: SwViewerStateSheetsProps | null;
  /** Null while the 3D model is shown. */
  sheetViewProps: SwViewerStateSheetViewProps | null;
  /** Null without a component tree, and when the 3D view failed. */
  treeProps: Pick<
    SwComponentTreeProps,
    "components" | "meshes" | "hidden" | "onHiddenChange" | "selected" | "onSelect" | "onIsolate" | "search" | "onSearchChange"
  > | null;
  /** Null without a model, and when the 3D view failed. */
  measureProps: Pick<
    SwMeasurePanelProps,
    "measurement" | "pins" | "mode" | "components" | "features" | "onPin" | "onRemovePin" | "onClear" | "locale"
  > | null;
}

/** State that belongs to one result and starts over with the next. */
interface ModelState {
  result: SwParseResult | null;
  section: SwSectionSpec | null;
  sectionOpen: boolean;
  picking: "face" | "cylinder" | null;
  hidden: string[];
  selected: string | null;
  search: string;
  measurement: SwMeasurement | null;
  pins: SwPinnedMeasurement[];
  sheet: number | null;
  /** The browser cannot show `previewLarge`. */
  largeFailed: boolean;
  frame: boolean;
}

const modelState = (result: SwParseResult | null): ModelState => ({
  result,
  section: null,
  sectionOpen: false,
  picking: null,
  hidden: initialHiddenComponents(result),
  selected: null,
  search: "",
  measurement: null,
  pins: [],
  // A drawing without a 3D model opens on its first sheet.
  sheet: result && !result.meshes.length && result.sheets?.length ? 0 : null,
  largeFailed: false,
  frame: false,
});

/** There are components to tell apart: a tree, or (drawings) several parts without one. */
const hasComponents = (result: SwParseResult | null) =>
  !!result?.components?.length || new Set(result?.meshes.map((m) => m.componentId).filter((id) => id !== undefined)).size > 1;

/** The component has something to show: it is known and not suppressed. */
const canIsolate = (result: SwParseResult | null, id: string | null) => {
  if (!result || id === null) return false;
  const node = flattenComponents(result.components).find((n) => n.id === id);
  return node ? !node.suppressed : result.meshes.some((m) => m.componentId === id);
};

/**
 * A drawing's `previewLarge` when it shows its only sheet in more detail than the sheet
 * image, as the picture for the large view.
 */
export const largeSheet = (result: SwParseResult | null): { bytes: Uint8Array; type: string } | null => {
  const large = result?.previewLarge;
  if (!large || result.sheets?.length !== 1) return null;
  const a = imageSize(large.bytes);
  const b = imageSize(result.sheets[0].image);
  return a && (!b || (a.width > b.width && a.height > b.height)) ? large : null;
};

/** The embedded thumbnail of a result that has nothing better to show. */
export const fallbackPreview = (result: SwParseResult | null, failed: boolean): SwPreviewImage | null => {
  if (!result?.preview?.length || result.sheets?.length || (result.meshes.length && !failed)) return null;
  return { bytes: result.preview, type: (result.previewType ?? "image/png") as SwPreviewImage["type"] };
};

/**
 * Viewer state for a result, with props for the building blocks. Per-model state
 * (section, picking, hidden and selected components, search, measurement, pins, sheet)
 * starts over when `result` changes; edges, colour, display and measure mode stay.
 *
 * ```tsx
 * const s = useSwViewerState(result, { defaultMeasureMode: null });
 * <SwToolbar {...s.toolbarProps} labels={labels.toolbar} />
 * <SwViewer {...s.viewerProps} viewCube />
 * {s.sheetViewProps && <SwSheetView {...s.sheetViewProps} />}
 * {s.treeProps && <SwComponentTree {...s.treeProps} />}
 * ```
 */
export function useSwViewerState(result: SwParseResult | null, options: UseSwViewerStateOptions = {}): SwViewerState {
  const { defaultMeasureMode = "auto", defaultEdges = true, defaultColorMode = "file", locale, formatDimension } = options;
  const viewerRef = useRef<SwViewerInstance | null>(null);
  const [edges, setEdges] = useState(defaultEdges);
  const [colorMode, setColorMode] = useState<SwColorMode>(defaultColorMode);
  const [displayMode, setDisplayMode] = useState<SwDisplayMode>("shaded");
  const [measureMode, setMeasureMode] = useState<SwMeasureMode | null>(defaultMeasureMode);
  const [error, setError] = useState<Error | null>(null);
  const failed = error !== null;

  // Adjusted during render, so a new result never renders with the previous one's state.
  const [stored, setStored] = useState(() => modelState(result));
  let model = stored;
  if (stored.result !== result) {
    model = modelState(result);
    setStored(model);
  }
  /** Patches the state of `forResult` only; late callbacks of an old result are dropped. */
  const patch = useCallback(
    (forResult: SwParseResult | null, p: Partial<Omit<ModelState, "result">>) =>
      setStored((m) => (m.result === forResult ? { ...m, ...p } : m)),
    [],
  );

  // What callbacks that outlive a render read.
  const latestRef = useRef({ options, model });
  useEffect(() => {
    latestRef.current = { options, model };
  });
  const report = (type: SwViewerActionType, via: SwViewerActionVia, value?: string) =>
    latestRef.current.options.onAction?.({ type, via, ...(value !== undefined ? { value } : {}) });

  const sheets = result?.sheets;
  const sheetUrls = useSheetUrls(sheets);
  const large = useMemo(() => (model.largeFailed ? null : largeSheet(result)), [result, model.largeFailed]);
  const largeUrl = useImageUrl(large);
  const preview = useMemo(() => fallbackPreview(result, failed), [result, failed]);
  const hasModel = !!result?.meshes.length;
  // Sheets need no WebGL.
  const sheet = model.sheet ?? (failed && sheets?.length ? 0 : null);
  const modelTools = hasModel && !failed && sheet === null;
  const ready = !!result && (!hasModel || model.frame);
  const sectionOpen = modelTools && model.sectionOpen;
  const selectable = useMemo(() => hasComponents(result), [result]);
  const hasSelection = useMemo(() => canIsolate(result, model.selected), [result, model.selected]);
  const box: SwBox | null = result?.stats ? { min: result.stats.bboxMin, max: result.stats.bboxMax } : null;

  const pickSection = (kind: "face" | "cylinder") => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const forResult = result;
    patch(forResult, { picking: kind });
    // Resolves with null when cancelled (Escape, cancelPick, a new model); never rejects.
    void viewer.pickSectionTarget(kind).then((spec) => {
      const { model: now } = latestRef.current;
      if (spec && now.result === forResult && now.section?.kind !== spec.kind) report("section", "model", spec.kind);
      setStored((m) => (m.result !== forResult ? m : { ...m, picking: m.picking === kind ? null : m.picking, section: spec ?? m.section }));
    });
  };
  const cancelPick = () => viewerRef.current?.cancelSectionPick();
  const setSection = (section: SwSectionSpec | null) => patch(result, { section });
  const setSectionOpen = (open: boolean) => patch(result, { sectionOpen: open });
  const setHidden = (hidden: string[]) => patch(result, { hidden });
  const setSelectedComponent = (id: string | null) => patch(result, { selected: id });
  const isolate = (id: string) => {
    if (result && canIsolate(result, id)) setHidden(isolateComponents(result.components, [id], result.meshes));
  };
  const showAll = () => setHidden([]);
  const setSheet = (index: number | null) => {
    if (index !== null) cancelPick();
    patch(result, index === null ? { sheet: index } : { sheet: index, sectionOpen: false });
  };
  const screenshot = async () => {
    if (!viewerRef.current) throw new Error("screenshot: no viewer");
    return viewerRef.current.screenshot();
  };

  // ---------- what the user does, reported to `onAction` ----------
  const userEdges = (on: boolean, via: SwViewerActionVia) => {
    setEdges(on);
    report("edges", via, on ? "on" : "off");
  };
  const userDisplayMode = (mode: SwDisplayMode, via: SwViewerActionVia) => {
    setDisplayMode(mode);
    if (mode !== displayMode) report("display-mode", via, mode);
  };
  const userSelect = (id: string | null, via: SwViewerActionVia) => {
    if (id === model.selected) return;
    setSelectedComponent(id);
    report("component-select", via, id === null ? "clear" : "select");
  };
  const userIsolate = (id: string | null, via: SwViewerActionVia) => {
    if (id === null || !canIsolate(result, id)) return false;
    isolate(id);
    report("component-visibility", via, "isolate");
    return true;
  };
  const userShowAll = (via: SwViewerActionVia) => {
    if (!model.hidden.length) return false;
    showAll();
    report("component-visibility", via, "show-all");
    return true;
  };
  const userHidden = (hidden: string[]) => {
    const now = new Set(hidden);
    setHidden(hidden);
    report("component-visibility", "tree", !hidden.length ? "show-all" : model.hidden.every((id) => now.has(id)) ? "hide" : "show");
  };
  const userSection = (section: SwSectionSpec | null) => {
    cancelPick();
    setSection(section);
    if (section?.kind !== model.section?.kind) report("section", "toolbar", section?.kind ?? "off");
  };
  const userSheet = (index: number | null) => {
    setSheet(index);
    if (index !== sheet) report("sheet", "toolbar", index === null ? "model" : "sheet");
  };

  const runShortcut = (shortcut: SwShortcut): boolean => {
    const viewer = viewerRef.current;
    if (!modelTools || !viewer) return false;
    switch (shortcut.type) {
      case "fit":
        viewer.fitSelection();
        report("view", "keyboard", "fit");
        return true;
      case "view":
        viewer.setView(shortcut.view);
        report("view", "keyboard", shortcut.view);
        return true;
      case "edges":
        userEdges(!edges, "keyboard");
        return true;
      case "display-mode":
        userDisplayMode(displayMode === shortcut.mode ? "shaded" : shortcut.mode, "keyboard");
        return true;
      case "isolate":
        return userIsolate(model.selected, "keyboard");
      case "show-all":
        return selectable && userShowAll("keyboard");
      case "search":
        return false;
    }
  };

  const viewerProps: SwViewerStateViewerProps = {
    result,
    edges,
    colorMode,
    displayMode,
    section: model.section,
    measureMode,
    hiddenComponents: model.hidden,
    selectedComponent: model.selected,
    onComponentPick: (id) => {
      if (selectable) userSelect(id, "model");
    },
    formatDimension: formatDimension ?? ((item) => formatDimensionDefault(item, { locale })),
    onMeasure: (m) => {
      patch(result, { measurement: m });
      latestRef.current.options.onMeasure?.(m);
    },
    onPinsChange: (pins) => patch(result, { pins }),
    onReady: (v) => {
      viewerRef.current = v;
      if (v) setError(null);
      latestRef.current.options.onReady?.(v);
    },
    onFirstFrame: () => {
      patch(result, { frame: true });
      latestRef.current.options.onFirstFrame?.();
    },
    // Apart from `onError`, so that `failed` is right even where an app replaces that.
    onFailed: setError,
    onError: (e) => {
      setError(e);
      latestRef.current.options.onError?.(e);
    },
  };

  const toolbarProps: SwViewerStateToolbarProps = {
    edges,
    onEdgesChange: modelTools ? (on) => userEdges(on, "toolbar") : undefined,
    colorMode,
    onColorModeChange:
      modelTools && result?.components?.length
        ? (mode) => {
            setColorMode(mode);
            report("color-mode", "toolbar", mode);
          }
        : undefined,
    displayMode,
    onDisplayModeChange: modelTools ? (mode) => userDisplayMode(mode, "toolbar") : undefined,
    measureMode,
    onMeasureModeChange: modelTools
      ? (mode) => {
          cancelPick();
          setMeasureMode(mode);
          report("measure-mode", "toolbar", mode ?? "off");
        }
      : undefined,
    section: model.section,
    onSectionChange: modelTools ? userSection : undefined,
    box,
    onPickSection: modelTools ? pickSection : undefined,
    sectionPicking: model.picking,
    onCancelPick: cancelPick,
    sectionOpen,
    onSectionOpenChange: setSectionOpen,
    hasSelection,
    onFitSelection:
      modelTools && selectable
        ? () => {
            viewerRef.current?.fitSelection();
            report("view", "toolbar", "fit-selection");
          }
        : undefined,
    onIsolate: modelTools && selectable ? () => userIsolate(model.selected, "toolbar") : undefined,
    hasHidden: model.hidden.length > 0,
    onShowAll: modelTools && selectable ? () => userShowAll("toolbar") : undefined,
    onView: modelTools
      ? (v) => {
          viewerRef.current?.setView(v);
          report("view", "toolbar", v);
        }
      : undefined,
    onResetView: modelTools
      ? () => {
          viewerRef.current?.setView("iso");
          report("view", "toolbar", "fit");
        }
      : undefined,
    locale,
  };

  return {
    viewerRef,
    hasModel,
    modelTools,
    ready,
    failed,
    error,
    preview,
    edges,
    setEdges,
    colorMode,
    setColorMode,
    displayMode,
    setDisplayMode,
    measureMode,
    setMeasureMode,
    section: model.section,
    setSection,
    sectionOpen,
    setSectionOpen,
    picking: model.picking,
    pickSection,
    cancelPick,
    hidden: model.hidden,
    setHidden,
    selectedComponent: model.selected,
    setSelectedComponent,
    isolate,
    showAll,
    measurement: model.measurement,
    pins: model.pins,
    sheet,
    setSheet,
    sheetUrls,
    box,
    screenshot,
    runShortcut,
    viewerProps,
    toolbarProps,
    sheetsProps: sheets?.length ? { sheets, urls: sheetUrls, selected: sheet, onSelect: userSheet, hasModel: hasModel && !failed } : null,
    sheetViewProps:
      sheets?.length && sheet !== null
        ? {
            sheets,
            urls: large ? (largeUrl ? [largeUrl] : []) : sheetUrls,
            index: sheet,
            onZoom: (direction, via) => report("sheet-zoom", via, direction),
            onError: large ? () => patch(result, { largeFailed: true }) : undefined,
          }
        : null,
    treeProps:
      result?.components?.length && !failed
        ? {
            components: result.components,
            meshes: result.meshes,
            hidden: model.hidden,
            onHiddenChange: userHidden,
            selected: model.selected,
            onSelect: (id) => userSelect(id, "tree"),
            onIsolate: (id) => userIsolate(id, "tree"),
            search: model.search,
            onSearchChange: (search) => {
              if (search && !model.search) report("tree-search", "tree");
              patch(result, { search });
            },
          }
        : null,
    measureProps:
      hasModel && !failed
        ? {
            measurement: model.measurement,
            pins: model.pins,
            mode: measureMode,
            components: result?.components,
            features: result?.features,
            onPin: () => {
              if (viewerRef.current?.pinMeasurement()) report("pin", "toolbar", "add");
            },
            onRemovePin: (id) => {
              viewerRef.current?.removePinnedMeasurement(id);
              report("pin", "toolbar", "remove");
            },
            onClear: () => {
              viewerRef.current?.clearMeasurements();
              report("pin", "toolbar", "clear");
            },
            locale,
          }
        : null,
  };
}
