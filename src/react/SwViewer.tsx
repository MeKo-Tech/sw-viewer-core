// React wrapper around createSwViewer: parses a source in a worker (or takes an
// already parsed result), shows its meshes, and falls back to the embedded
// thumbnail when the file has no display mesh.

import { type CSSProperties, type HTMLAttributes, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ColorRepresentation } from "three";
import type { SwMeasureItem } from "../geometry/measure.ts";
import type { SwPinnedMeasurement } from "../three/measure.ts";
import { formatDimension as defaultFormatDimension, type SwMeasureMode, type SwMeasurement, type SwViewerPick } from "../three/measureModel.ts";
import type { SwSectionSpec } from "../three/section.ts";
import { defaultViewCubeLabels, type SwViewCubeColors, type SwViewCubeLabels } from "../three/viewCube.ts";
import {
  createSwViewer,
  type SwColorMode,
  type SwViewer as SwViewerInstance,
  type SwViewerOptions,
} from "../three/viewer.ts";
import type { SwDisplayMode, SwParseResult } from "../types.ts";
import { idSetKey, sectionKey } from "./helpers.ts";
import { type SwSource, useSwParse } from "./useSwParse.ts";

/** Viewer setup, read once on mount. */
export type SwViewerSetup = Pick<SwViewerOptions, "pixelRatio" | "maxPixelRatio" | "lighting">;

type DivAttributes = Omit<HTMLAttributes<HTMLDivElement>, "onError" | "onSelect" | "children" | "className" | "style">;

export interface SwViewerProps extends DivAttributes {
  /** File or bytes to parse. Requires `createWorker`. */
  source?: SwSource | null;
  /** Worker factory. With Vite: `import SwParseWorker from "@meko-tech/sw-viewer-core/worker?worker"`, then `() => new SwParseWorker()`. */
  createWorker?: () => Worker;
  /** Already parsed result; takes precedence over `source`. */
  result?: SwParseResult | null;
  timeoutMs?: number;
  /** Limit for the worker to load (default 60 s). */
  startTimeoutMs?: number;
  /** Clear color, default white. */
  background?: ColorRepresentation;
  onResult?: (result: SwParseResult) => void;
  /** Parse errors, and WebGL errors when the viewer cannot be created. */
  onError?: (error: Error) => void;
  /** The viewer cannot be created (no WebGL). Called before `onError` gets the same error. */
  onFailed?: (error: Error) => void;
  /** Called after the first frame with a new model was drawn, e.g. to hide an overlay. */
  onFirstFrame?: () => void;
  /** The viewer instance after mount (null on unmount), e.g. for `resetView()`. */
  onReady?: (viewer: SwViewerInstance | null) => void;
  /** Pixel ratio and lighting; changes after mount are ignored. */
  viewerOptions?: SwViewerSetup;
  /** Show the embedded thumbnail when there is no mesh (default true). */
  preview?: boolean;
  /** Show the model edges (default true). */
  edges?: boolean;
  /** `file` (default): file colours; `part`: one colour per part file. */
  colorMode?: SwColorMode;
  /** `shaded` (default), `xray` or `wireframe`. */
  displayMode?: SwDisplayMode;
  /** Section plane, or null/undefined for none. */
  section?: SwSectionSpec | null;
  /** Measure pick filter; null/undefined turns measuring off. */
  measureMode?: SwMeasureMode | null;
  /**
   * Hidden component ids (controlled). Without it, the viewer starts with the components
   * SolidWorks saved as hidden; see `initialHiddenComponents`.
   */
  hiddenComponents?: readonly string[];
  /** Highlighted component (controlled), null for none. */
  selectedComponent?: string | null;
  /**
   * A tap or click on a component while measuring is off, null for empty space. Only
   * reports: pass the id back as `selectedComponent`.
   */
  onComponentPick?: (id: string | null) => void;
  /** Orientation cube in the top-right corner (default false). */
  viewCube?: boolean;
  /** Texts on the cube faces (default English). */
  viewCubeLabels?: SwViewCubeLabels;
  /** Cube colours; unset ones come from the `--sw-cube-*` custom properties, read when the cube is built. */
  viewCubeColors?: Partial<SwViewCubeColors>;
  /** Text of dimension labels (default `formatDimension`); used for dimensions drawn afterwards. */
  formatDimension?: (item: SwMeasureItem) => string;
  onMeasure?: (measurement: SwMeasurement | null) => void;
  onSelect?: (picks: SwViewerPick[]) => void;
  onPinsChange?: (pins: SwPinnedMeasurement[]) => void;
  className?: string;
  style?: CSSProperties;
  /** Overlay rendered inside the container, e.g. a spinner. */
  children?: ReactNode;
}

const missingWorker = (): Worker => {
  throw new Error("SwViewer: createWorker is required when source is set");
};

const fillStyle: CSSProperties = { position: "absolute", inset: 0 };

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const previewStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  margin: "auto",
  maxWidth: "100%",
  maxHeight: "100%",
  objectFit: "contain",
  pointerEvents: "none",
};

export function SwViewer({
  source = null,
  createWorker,
  result = null,
  timeoutMs,
  startTimeoutMs,
  background = 0xffffff,
  onResult,
  onError,
  onFailed,
  onFirstFrame,
  onReady,
  viewerOptions,
  preview = true,
  edges = true,
  colorMode = "file",
  displayMode = "shaded",
  section = null,
  measureMode = null,
  hiddenComponents,
  selectedComponent,
  onComponentPick,
  viewCube = false,
  viewCubeLabels,
  viewCubeColors,
  formatDimension,
  onMeasure,
  onSelect,
  onPinsChange,
  className,
  style,
  children,
  ...divProps
}: SwViewerProps) {
  if (source && !createWorker) {
    throw new Error("SwViewer: createWorker is required when source is set");
  }

  const parse = useSwParse(result ? null : source, createWorker ?? missingWorker, { timeoutMs, startTimeoutMs });
  const effective = result ?? (parse.status === "done" ? parse.result : null);

  // Callbacks through refs, so inline functions neither retrigger effects nor fire twice.
  const onResultRef = useRef(onResult);
  const onErrorRef = useRef(onError);
  const onFailedRef = useRef(onFailed);
  const onFirstFrameRef = useRef(onFirstFrame);
  const onReadyRef = useRef(onReady);
  const onMeasureRef = useRef(onMeasure);
  const onSelectRef = useRef(onSelect);
  const onPinsChangeRef = useRef(onPinsChange);
  const onComponentPickRef = useRef(onComponentPick);
  const formatRef = useRef(formatDimension);
  // Current state for a (re)created viewer, e.g. after a StrictMode remount.
  const initialRef = useRef({ background, edges, colorMode, displayMode, viewCube, viewCubeLabels, viewCubeColors });
  useEffect(() => {
    onResultRef.current = onResult;
    onErrorRef.current = onError;
    onFailedRef.current = onFailed;
    onFirstFrameRef.current = onFirstFrame;
    onReadyRef.current = onReady;
    onMeasureRef.current = onMeasure;
    onSelectRef.current = onSelect;
    onPinsChangeRef.current = onPinsChange;
    onComponentPickRef.current = onComponentPick;
    formatRef.current = formatDimension;
    initialRef.current = { background, edges, colorMode, displayMode, viewCube, viewCubeLabels, viewCubeColors };
  });
  const notifiedRef = useRef<unknown>(null);
  useEffect(() => {
    if (notifiedRef.current === parse) return;
    notifiedRef.current = parse;
    if (parse.status === "done") onResultRef.current?.(parse.result);
    else if (parse.status === "error") onErrorRef.current?.(parse.error);
  }, [parse]);

  // Viewer lifecycle. Effects run in declaration order, so the model effect below
  // always sees the viewer of the current mount (also under StrictMode remounts).
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SwViewerInstance | null>(null);
  const setupRef = useRef(viewerOptions);
  const failedRef = useRef(false);
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    let viewer: SwViewerInstance;
    try {
      viewer = createSwViewer(host, {
        ...setupRef.current,
        ...initialRef.current,
        onFirstFrame: () => onFirstFrameRef.current?.(),
        onMeasure: (m) => onMeasureRef.current?.(m),
        onSelect: (p) => onSelectRef.current?.(p),
        onPinsChange: (p) => onPinsChangeRef.current?.(p),
        onComponentPick: (id) => onComponentPickRef.current?.(id),
        formatDimension: (item) => (formatRef.current ?? defaultFormatDimension)(item),
      });
    } catch (err) {
      // No WebGL, or the browser's context limit: report it instead of crashing the tree.
      // Once, also when StrictMode mounts twice.
      if (!failedRef.current) {
        const error = err instanceof Error ? err : new Error(String(err));
        onFailedRef.current?.(error);
        onErrorRef.current?.(error);
      }
      failedRef.current = true;
      return;
    }
    failedRef.current = false;
    viewerRef.current = viewer;
    onReadyRef.current?.(viewer);
    return () => {
      viewerRef.current = null;
      onReadyRef.current?.(null);
      viewer.dispose();
    };
  }, []);

  useEffect(() => {
    viewerRef.current?.setModel(effective);
  }, [effective]);

  // Keyed by content, so inline arrays and objects don't reapply on every render (each
  // apply drops the hover, prunes picks and recomputes the section contour).
  const hiddenKey = idSetKey(hiddenComponents);
  useEffect(() => {
    if (hiddenComponents) viewerRef.current?.setHiddenComponents(hiddenComponents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenKey, effective]);

  // Also after a new model, which clears the selection.
  useEffect(() => {
    if (selectedComponent !== undefined) viewerRef.current?.setSelectedComponent(selectedComponent);
  }, [selectedComponent, effective]);

  const sectionSpecKey = sectionKey(section);
  useEffect(() => {
    viewerRef.current?.setSection(section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionSpecKey]);

  useEffect(() => {
    viewerRef.current?.setMeasureMode(measureMode);
  }, [measureMode]);

  useEffect(() => {
    viewerRef.current?.setEdgesVisible(edges);
  }, [edges]);

  useEffect(() => {
    viewerRef.current?.setColorMode(colorMode);
  }, [colorMode]);

  useEffect(() => {
    viewerRef.current?.setDisplayMode(displayMode);
  }, [displayMode]);

  // The initial cube comes from the options; later toggles and label changes go here.
  const cubeKey = `${viewCube}:${JSON.stringify(viewCubeLabels ?? null)}:${JSON.stringify(viewCubeColors ?? null)}`;
  const cubeKeyRef = useRef(cubeKey);
  useEffect(() => {
    if (cubeKeyRef.current === cubeKey) return;
    cubeKeyRef.current = cubeKey;
    viewerRef.current?.setViewCube(viewCube, viewCubeLabels ?? defaultViewCubeLabels, viewCubeColors ?? {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cubeKey]);

  useEffect(() => {
    viewerRef.current?.setBackground(background);
  }, [background]);

  // Thumbnail fallback for results without display meshes.
  const previewBytes = preview && effective && !effective.meshes.length ? effective.preview : undefined;
  const previewType = effective?.previewType ?? "image/png";
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!previewBytes?.length) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([previewBytes as Uint8Array<ArrayBuffer>], { type: previewType }));
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewBytes, previewType]);

  // The canvas and overlays fill the container, so it must be positioned. Only a
  // container the app left static is made relative; its own position (inline or from a
  // class, e.g. absolute) stays.
  const rootRef = useRef<HTMLDivElement>(null);
  const forcedRef = useRef(false);
  const stylePosition = style?.position;
  useIsoLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (stylePosition) {
      forcedRef.current = false;
      return;
    }
    if (forcedRef.current) el.style.position = "";
    forcedRef.current = el.ownerDocument.defaultView?.getComputedStyle(el).position === "static";
    if (forcedRef.current) el.style.position = "relative";
  }, [className, stylePosition]);

  return (
    <div {...divProps} ref={rootRef} className={className} style={style}>
      <div ref={canvasHostRef} style={fillStyle} />
      {previewUrl && previewBytes ? <img src={previewUrl} alt="" style={previewStyle} /> : null}
      {children}
    </div>
  );
}
