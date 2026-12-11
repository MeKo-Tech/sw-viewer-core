// Zoom and pan of an image with wheel, pinch, drag, double tap and keys (maths in panZoom.ts).

import { type KeyboardEvent, type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  clampPanZoom,
  isZoomed,
  PAN_ZOOM_FIT,
  PAN_ZOOM_MAX,
  PAN_ZOOM_STEP,
  PAN_ZOOM_TAP,
  type PanZoom,
  type PanZoomPoint,
  panBy,
  panZoomKey,
  pinch,
  wheelFactor,
  zoomAt,
} from "./panZoom.ts";

export type SwZoomDirection = "in" | "out" | "reset";
/** A button, a key, or a gesture on the image. */
export type SwZoomVia = "toolbar" | "keyboard" | "model";

/** Pointer travel in px up to which a press counts as a tap. */
const TAP_SLOP = 5;
const TAP_MS = 350;
/** A wheel or pinch without a pause this long reports one zoom. */
const GESTURE_PAUSE_MS = 500;

/**
 * Zoom state of the element `contentRef`, centred in `viewRef`. Spread `handlers` on
 * the view and set `transform` on the content. State starts over with a new `key`.
 */
export function usePanZoom(
  viewRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  onZoom?: (direction: SwZoomDirection, via: SwZoomVia) => void,
) {
  const [state, setState] = useState<PanZoom>(PAN_ZOOM_FIT);
  const pointers = useRef(new Map<number, PanZoomPoint>());
  const press = useRef({ x: 0, y: 0, time: 0, moved: false });
  const lastTap = useRef({ x: 0, y: 0, time: Number.NEGATIVE_INFINITY });
  const lastGesture = useRef(Number.NEGATIVE_INFINITY);
  const onZoomRef = useRef(onZoom);
  useEffect(() => {
    onZoomRef.current = onZoom;
  });

  const measure = useCallback(() => {
    const view = viewRef.current;
    const content = contentRef.current;
    return view && content
      ? { viewW: view.clientWidth, viewH: view.clientHeight, contentW: content.offsetWidth, contentH: content.offsetHeight }
      : null;
  }, [viewRef, contentRef]);

  /** A pointer position from the centre of the view. */
  const local = useCallback(
    (e: { clientX: number; clientY: number }): PanZoomPoint => {
      const r = viewRef.current?.getBoundingClientRect();
      return r ? { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 } : { x: 0, y: 0 };
    },
    [viewRef],
  );

  const reportGesture = useCallback((factor: number, time: number) => {
    if (time - lastGesture.current > GESTURE_PAUSE_MS) onZoomRef.current?.(factor > 1 ? "in" : "out", "model");
    lastGesture.current = time;
  }, []);

  // React's wheel listeners are passive, so they cannot keep the page from scrolling.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const onWheel = (e: WheelEvent) => {
      const size = measure();
      const factor = wheelFactor(e);
      e.preventDefault();
      if (!size || factor === 1) return;
      const at = local(e);
      setState((s) => zoomAt(s, factor, at, size));
      reportGesture(factor, e.timeStamp);
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, [viewRef, measure, local, reportGesture]);

  // The view changes size with full screen, the side bar and rotated tablets.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const size = measure();
      if (size) setState((s) => clampPanZoom(s, size));
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, [viewRef, measure]);

  const zoom = (factor: number, via: SwZoomVia, at: PanZoomPoint = { x: 0, y: 0 }) => {
    const size = measure();
    if (!size) return;
    setState((s) => zoomAt(s, factor, at, size));
    onZoomRef.current?.(factor > 1 ? "in" : "out", via);
  };
  const reset = (via: SwZoomVia) => {
    setState(PAN_ZOOM_FIT);
    onZoomRef.current?.("reset", via);
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || pointers.current.size > 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Only a press that was alone from start to end can be a tap.
    press.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: pointers.current.size > 0 };
    pointers.current.set(e.pointerId, local(e));
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const from = pointers.current.get(e.pointerId);
    if (!from) return;
    const p = press.current;
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TAP_SLOP) return;
      p.moved = true;
    }
    const to = local(e);
    pointers.current.set(e.pointerId, to);
    const size = measure();
    if (!size) return;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      setState((s) => pinch(s, from, other, to, other, size));
      reportGesture(Math.hypot(to.x - other.x, to.y - other.y) / (Math.hypot(from.x - other.x, from.y - other.y) || 1), e.timeStamp);
    } else {
      setState((s) => panBy(s, to.x - from.x, to.y - from.y, size));
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const p = press.current;
    if (p.moved || e.timeStamp - p.time > TAP_MS) return;
    const last = lastTap.current;
    if (e.timeStamp - last.time > TAP_MS || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 30) {
      lastTap.current = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      return;
    }
    lastTap.current = { x: 0, y: 0, time: Number.NEGATIVE_INFINITY };
    if (isZoomed(state)) reset("model");
    else zoom(PAN_ZOOM_TAP, "model", local(e));
  };

  const onPointerCancel = (e: PointerEvent<HTMLElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const action = panZoomKey(e.key, state);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    if ("zoom" in action) zoom(action.zoom, "keyboard");
    else if ("reset" in action) reset("keyboard");
    else {
      const size = measure();
      const [dx, dy] = action.pan;
      if (size) setState((s) => panBy(s, dx, dy, size));
    }
  };

  return {
    scale: state.scale,
    zoomed: isZoomed(state),
    atMax: state.scale >= PAN_ZOOM_MAX,
    transform: state.scale === 1 && !state.x && !state.y ? undefined : `translate(${state.x}px, ${state.y}px) scale(${state.scale})`,
    zoomIn: () => zoom(PAN_ZOOM_STEP, "toolbar"),
    zoomOut: () => zoom(1 / PAN_ZOOM_STEP, "toolbar"),
    reset: () => reset("toolbar"),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel, onKeyDown },
  };
}
