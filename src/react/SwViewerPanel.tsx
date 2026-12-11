// Ready-made viewer: toolbar, 3D view with orientation cube, and a side bar with
// sheets, component tree, measurement and model info, wired together by
// useSwViewerState. Apps that want their own layout use that hook with the building
// blocks (SwViewer, SwToolbar, …) directly.

import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ColorRepresentation } from "three";
import type { SwMeasureItem } from "../geometry/measure.ts";
import type { SwMeasureMode, SwMeasurement } from "../three/measureModel.ts";
import type { SwStandardView, SwViewCubeColors } from "../three/viewCube.ts";
import type { SwViewer as SwViewerInstance } from "../three/viewer.ts";
import type { SwParseResult } from "../types.ts";
import type { SwViewerAction, SwViewerActionType, SwViewerActionVia } from "./actions.ts";
import { cx } from "./helpers.ts";
import { type DeepPartial, defaultViewerPanelLabels, mergeLabels, sheetName, type SwViewerPanelLabels } from "./labels.ts";
import { listenForEscape, usesArrowKeys } from "./panelKeys.ts";
import { shortcutOf, shouldIgnore, TREE_SEARCH_SELECTOR } from "./shortcuts.ts";
import { SwComponentTree } from "./SwComponentTree.tsx";
import { SwInfoPanel } from "./SwInfoPanel.tsx";
import { SwMeasurePanel } from "./SwMeasurePanel.tsx";
import { SwSheets, SwSheetView, SwZoomImage } from "./SwSheets.tsx";
import { SwToolbar } from "./SwToolbar.tsx";
import { SwViewer, type SwViewerSetup } from "./SwViewer.tsx";
import { isFullscreen, useFullscreen } from "./useFullscreen.ts";
import { useImageUrl } from "./useImageUrl.ts";
import { useSwViewerState } from "./useSwViewerState.ts";
import { type SwSource, useSwParse } from "./useSwParse.ts";

/** `side`: a column next to the model; `drawer`: slides over the model; false: none. */
export type SwSidebarMode = "side" | "drawer";

export interface SwViewerPanelProps {
  /** File or bytes to parse. Requires `createWorker`. */
  source?: SwSource | null;
  createWorker?: () => Worker;
  /** Already parsed result; takes precedence over `source`. */
  result?: SwParseResult | null;
  timeoutMs?: number;
  /** Limit for the worker to load (default 60 s). */
  startTimeoutMs?: number;
  /** File name for the info panel and saved images (default: `source.name` for a File). */
  fileName?: string;
  labels?: DeepPartial<SwViewerPanelLabels>;
  /** Number locale, e.g. `de-DE` (default `en-US`). */
  locale?: string;
  /** Measure mode on load (default "auto"; null: off). */
  defaultMeasureMode?: SwMeasureMode | null;
  /** Edges on load (default true). */
  defaultEdges?: boolean;
  /** Orientation cube (default true). */
  viewCube?: boolean;
  /** Cube colours (else the `--sw-cube-*` variables, else the defaults). */
  viewCubeColors?: Partial<SwViewCubeColors>;
  /** Standard views offered in the toolbar (default front, top, right, iso; `[]`: only "fit"). */
  views?: readonly SwStandardView[];
  /**
   * Side bar with sheets, tree, measurement and info: `"side"` (or true, the default) as
   * a column, `"drawer"` over the model (tablets), false for none.
   */
  sidebar?: boolean | SwSidebarMode;
  /** Side bar open (controlled). */
  sidebarOpen?: boolean;
  /** Side bar open on load and after `sidebar` changes, when uncontrolled (default: open as a column, closed as a drawer). */
  defaultSidebarOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  /** Toolbar button that opens and closes the side bar (default: shown for the drawer only). */
  sidebarToggle?: boolean;
  /** Show the components' saved file paths as tooltips in the tree (default false). */
  showComponentPaths?: boolean;
  /** Density in g/cm³ for the mass (default 7.85). */
  defaultDensity?: number;
  onDensityChange?: (density: number) => void;
  /** Text of dimension labels (default `formatDimension` with `locale`). */
  formatDimension?: (item: SwMeasureItem) => string;
  /** Value with unit in the measure panel (default `formatMeasureValue` with `locale`). */
  formatValue?: (item: SwMeasureItem) => string;
  /** Keyboard shortcuts while the focus is in the panel (default true). Escape works either way. */
  shortcuts?: boolean;
  /** Toolbar button for full screen (default true); turn it off where the panel fills the screen anyway. */
  fullscreenButton?: boolean;
  /** Toolbar buttons for shaded, X-ray and wireframe (default true). Without them, their keys are off too. */
  displayModeButtons?: boolean;
  /** Toolbar button that saves an image of the 3D view (default true). */
  screenshotButton?: boolean;
  /** Takes the image of the screenshot button, instead of downloading it. */
  onScreenshot?: (image: Blob, fileName: string) => void;
  background?: ColorRepresentation;
  viewerOptions?: SwViewerSetup;
  onResult?: (result: SwParseResult) => void;
  /** Parsing failed, or WebGL did; called once for either. The panel shows what it can of the file. */
  onError?: (error: Error) => void;
  onReady?: (viewer: SwViewerInstance | null) => void;
  /** After the first frame of a new model was drawn. */
  onFirstFrame?: () => void;
  onMeasure?: (measurement: SwMeasurement | null) => void;
  /** What the user does, for usage analytics: kinds of actions only, never names or ids. */
  onAction?: (action: SwViewerAction) => void;
  /** Extra controls at the end of the toolbar. */
  toolbarExtra?: ReactNode;
  /**
   * Shown over the model until it is on screen (while there is no result, then until
   * its first frame), e.g. a spinner; not after an error.
   */
  loadingOverlay?: ReactNode;
  /**
   * Shown over the model area when there is nothing to show, not even a thumbnail, e.g. a
   * download button. Without it a status text says so.
   */
  fallback?: ReactNode;
  /** Rendered inside the model area (a positioned box), e.g. own overlays. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const missingWorker = (): Worker => {
  throw new Error("SwViewerPanel: createWorker is required when source is set");
};

const PanelIcon = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
    <path d={open ? "m8 10 2 2-2 2" : "m10 10-2 2 2 2"} />
  </svg>
);

/** Name of a saved image: the file's, without the SolidWorks extension. */
const imageName = (fileName: string | undefined) => `${fileName?.replace(/\.sld(prt|asm|drw)$/i, "") || "model"}.png`;

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export function SwViewerPanel({
  source = null,
  createWorker,
  result: given = null,
  timeoutMs,
  startTimeoutMs,
  fileName,
  labels: partial,
  locale,
  defaultMeasureMode = "auto",
  defaultEdges = true,
  viewCube = true,
  viewCubeColors,
  views,
  sidebar = true,
  sidebarOpen,
  defaultSidebarOpen,
  onSidebarOpenChange,
  sidebarToggle,
  showComponentPaths = false,
  defaultDensity,
  onDensityChange,
  formatDimension,
  formatValue,
  shortcuts = true,
  fullscreenButton = true,
  displayModeButtons = true,
  screenshotButton = true,
  onScreenshot,
  background,
  viewerOptions,
  onResult,
  onError,
  onReady,
  onFirstFrame,
  onMeasure,
  onAction,
  toolbarExtra,
  loadingOverlay,
  fallback,
  children,
  className,
  style,
}: SwViewerPanelProps) {
  if (source && !given && !createWorker) throw new Error("SwViewerPanel: createWorker is required when source is set");
  const L = useMemo(() => mergeLabels(defaultViewerPanelLabels, partial), [partial]);
  const parse = useSwParse(given ? null : source, createWorker ?? missingWorker, { timeoutMs, startTimeoutMs });
  const result = given ?? (parse.status === "done" ? parse.result : null);
  const name = fileName ?? (typeof File !== "undefined" && source instanceof File ? source.name : undefined);
  const s = useSwViewerState(result, { defaultMeasureMode, defaultEdges, locale, formatDimension, onMeasure, onReady, onFirstFrame, onError, onAction });

  const report = (type: SwViewerActionType, via: SwViewerActionVia, value?: string) => onAction?.({ type, via, ...(value ? { value } : {}) });
  const panelRef = useRef<HTMLDivElement>(null);
  const { fullscreen, fallback: overPage, setFullscreen } = useFullscreen(panelRef);
  const sideRef = useRef<HTMLElement>(null);

  const mode: SwSidebarMode | null = sidebar === true ? "side" : sidebar === false ? null : sidebar;
  const [ownOpen, setOwnOpen] = useState(defaultSidebarOpen ?? mode !== "drawer");
  // A tablet that is turned, say: a drawer must not open over the model, nor a column stay shut.
  const [ownMode, setOwnMode] = useState(mode);
  if (ownMode !== mode) {
    setOwnMode(mode);
    setOwnOpen(defaultSidebarOpen ?? mode !== "drawer");
  }
  const open = sidebarOpen ?? ownOpen;
  const setOpen = (next: boolean, via: SwViewerActionVia) => {
    setOwnOpen(next);
    onSidebarOpenChange?.(next);
    report("sidebar", via, next ? "open" : "close");
  };
  const sideShown = !!mode && !!result;
  const showToggle = sideShown && (sidebarToggle ?? mode === "drawer");
  const sideId = useId();

  /** Moves the focus out of `el`, which is about to close, so that the keys keep working. */
  const leave = (el: Element | null | undefined, to: string) => {
    const panel = panelRef.current;
    const active = (panel?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement;
    if (panel && active && el?.contains(active)) (panel.querySelector<HTMLElement>(to) ?? panel).focus();
  };

  /** Cancels or closes the first thing that is open; false when nothing is. */
  const cancel = (): boolean => {
    const panel = panelRef.current;
    if (panel && isFullscreen(panel)) {
      // Browsers leave full screen themselves, mostly without passing on the key.
      setFullscreen(false);
    } else if (s.sectionOpen) {
      leave(panel?.querySelector(".sw-menu-body"), ".sw-menu > summary");
      s.setSectionOpen(false);
    } else if (s.modelTools && s.picking) {
      s.cancelPick();
    } else if (mode === "drawer" && sideShown && open && (sidebarOpen === undefined || onSidebarOpenChange)) {
      leave(sideRef.current, ".sw-sidebar-toggle");
      setOpen(false, "keyboard");
    } else if (s.modelTools && s.measurement) {
      s.viewerRef.current?.clearSelection();
    } else if (!s.failed && s.selectedComponent !== null) {
      s.setSelectedComponent(null);
      report("component-select", "keyboard", "clear");
    } else if (overPage) {
      setFullscreen(false);
      report("fullscreen", "keyboard", "off");
    } else {
      return false;
    }
    return true;
  };
  const cancelRef = useRef(cancel);
  // "/" opens the side bar first; its search field can take the focus once it is shown.
  const searchDueRef = useRef(false);
  useEffect(() => {
    cancelRef.current = cancel;
    if (searchDueRef.current) sideRef.current?.querySelector<HTMLElement>(TREE_SEARCH_SELECTOR)?.focus();
    searchDueRef.current = false;
  });
  useEffect(() => {
    const panel = panelRef.current;
    const view = panel?.ownerDocument.defaultView;
    return panel && view ? listenForEscape(view, panel, () => cancelRef.current()) : undefined;
  }, []);

  const focusSearch = (): boolean => {
    if (!sideShown || !s.treeProps) return false;
    if (open) sideRef.current?.querySelector<HTMLElement>(TREE_SEARCH_SELECTOR)?.focus();
    else {
      searchDueRef.current = true;
      setOpen(true, "keyboard");
    }
    return true;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Not for what `children` or `toolbarExtra` show elsewhere in the page.
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    const target = e.nativeEvent.composedPath()[0];
    // Dialogs around the panel page on the arrow keys.
    if (e.key.startsWith("Arrow") && usesArrowKeys(target)) e.stopPropagation();
    if (!shortcuts || shouldIgnore(target)) return;
    const shortcut = shortcutOf(e.nativeEvent);
    if (!shortcut || (shortcut.type === "display-mode" && !displayModeButtons)) return;
    if (!(shortcut.type === "search" ? focusSearch() : s.runShortcut(shortcut))) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const saveImage = () => {
    report("screenshot", "toolbar");
    s.screenshot().then(
      (blob) => (onScreenshot ?? download)(blob, imageName(name)),
      (error: unknown) => console.error("sw-viewer:", error),
    );
  };

  const onResultRef = useRef(onResult);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onResultRef.current = onResult;
    onErrorRef.current = onError;
  });
  useEffect(() => {
    if (parse.status === "done") onResultRef.current?.(parse.result);
    else if (parse.status === "error") onErrorRef.current?.(parse.error);
  }, [parse]);

  const parsing = parse.status === "parsing";
  const parseError = parse.status === "error" ? parse.error : null;
  // A thumbnail instead of the model: after an error, or when the file has nothing else.
  const thumbnail = (parse.status === "error" ? parse.preview : null) ?? s.preview;
  const [brokenThumbnail, setBrokenThumbnail] = useState<unknown>(null);
  const image = thumbnail === brokenThumbnail ? null : thumbnail;
  const imageUrl = useImageUrl(image);
  const nothing = !image && (!!parseError || (!!result && s.sheet === null && (!s.hasModel || s.failed)));
  const error = parseError ?? (nothing ? s.error : null);
  const status = image
    ? L.previewOnly
    : nothing
      ? fallback
        ? null
        : parseError
          ? (L.error?.(parseError) ?? parseError.message)
          : (error?.message ?? L.empty)
      : parsing && !loadingOverlay
        ? (L.loading ?? null)
        : null;
  // Without WebGL there is no first frame to wait for, but still a file.
  const loading = !s.ready && !parseError && !(result && s.failed);

  return (
    <div
      ref={panelRef}
      className={cx("sw-panel", className)}
      // Presses next to the controls keep the focus, and so the keys, in the panel.
      tabIndex={-1}
      style={{ outline: "none", ...style }}
      data-sidebar={mode ?? undefined}
      data-fullscreen={overPage ? "" : undefined}
      onKeyDown={onKeyDown}
    >
      <SwToolbar
        className="sw-panel-toolbar"
        labels={L.toolbar}
        views={views}
        {...s.toolbarProps}
        onDisplayModeChange={displayModeButtons ? s.toolbarProps.onDisplayModeChange : undefined}
        onScreenshot={screenshotButton && s.modelTools ? saveImage : undefined}
        fullscreen={fullscreen}
        onFullscreenChange={
          fullscreenButton
            ? (on) => {
                setFullscreen(on);
                report("fullscreen", "toolbar", on ? "on" : "off");
              }
            : undefined
        }
      >
        {s.sheetsProps?.hasModel ? (
          <div className="sw-group" role="group" aria-label={L.sheets.title}>
            <button type="button" className="sw-btn" aria-pressed={s.sheet === null} onClick={() => s.sheetsProps?.onSelect(null)}>
              {L.sheets.model}
            </button>
            <button type="button" className="sw-btn" aria-pressed={s.sheet !== null} onClick={() => s.sheetsProps?.onSelect(s.sheet ?? 0)}>
              {s.sheetsProps.sheets.length === 1 ? sheetName(L.sheets, s.sheetsProps.sheets[0].name, 0) : L.sheets.title}
            </button>
          </div>
        ) : null}
        {toolbarExtra}
        {showToggle ? (
          <button
            type="button"
            className="sw-btn sw-btn-icon sw-sidebar-toggle"
            aria-expanded={open}
            aria-controls={sideId}
            aria-label={open ? L.sidebarHide : L.sidebarShow}
            title={open ? L.sidebarHide : L.sidebarShow}
            onClick={() => setOpen(!open, "toolbar")}
          >
            <PanelIcon open={open} />
          </button>
        ) : null}
      </SwToolbar>
      <div className="sw-panel-body" data-side={sideShown && mode === "side" && open ? "" : undefined}>
        <div className="sw-panel-stage">
          <SwViewer
            className="sw-panel-viewer"
            {...s.viewerProps}
            background={background}
            viewerOptions={viewerOptions}
            viewCube={viewCube}
            viewCubeLabels={L.viewCube}
            viewCubeColors={viewCubeColors}
            preview={false}
          />
          {s.sheetViewProps ? <SwSheetView {...s.sheetViewProps} labels={L.sheets} /> : null}
          {imageUrl ? <SwZoomImage key={imageUrl} src={imageUrl} alt={name ?? L.previewOnly} labels={L.sheets} onZoom={(direction, via) => report("sheet-zoom", via, direction)} onError={() => setBrokenThumbnail(image)} /> : null}
          {nothing ? fallback : null}
          {status ? (
            <div className={cx("sw-status", error && "sw-status-error")} role="status">
              {status}
            </div>
          ) : null}
          {loadingOverlay && loading ? <div className="sw-panel-loading">{loadingOverlay}</div> : null}
          {children}
        </div>
        {sideShown ? (
          <aside ref={sideRef} id={sideId} className="sw-panel-side" data-drawer={mode === "drawer" ? "" : undefined} hidden={!open}>
            {s.sheetsProps ? <SwSheets {...s.sheetsProps} labels={L.sheets} /> : null}
            {s.treeProps ? <SwComponentTree {...s.treeProps} labels={L.tree} showPaths={showComponentPaths} /> : null}
            {s.measureProps ? <SwMeasurePanel {...s.measureProps} formatValue={formatValue} labels={L.measure} /> : null}
            <SwInfoPanel result={result} fileName={name} defaultDensity={defaultDensity} onDensityChange={onDensityChange} locale={locale} labels={L.info} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
