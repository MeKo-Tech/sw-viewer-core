// The maths of zooming and panning an image, without React or a DOM. Offsets are CSS
// pixels from the centre of the view; at scale 1 the image fits the view.

export interface PanZoom {
  scale: number;
  /** Offset of the image's centre from the view's centre. */
  x: number;
  y: number;
}

/** Sizes of the view and of the image at scale 1, in CSS pixels. */
export interface PanZoomSize {
  viewW: number;
  viewH: number;
  contentW: number;
  contentH: number;
}

export interface PanZoomPoint {
  x: number;
  y: number;
}

export const PAN_ZOOM_FIT: PanZoom = { scale: 1, x: 0, y: 0 };
export const PAN_ZOOM_MAX = 10;
/** Zoom factor of the buttons and keys, and of a double tap. */
export const PAN_ZOOM_STEP = 1.5;
export const PAN_ZOOM_TAP = 2.5;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Keeps the scale in range and the view filled: no gap opens on a side the image could cover. */
export const clampPanZoom = (s: PanZoom, size: PanZoomSize): PanZoom => {
  const scale = clamp(s.scale, 1, PAN_ZOOM_MAX);
  const mx = Math.max(0, (size.contentW * scale - size.viewW) / 2);
  const my = Math.max(0, (size.contentH * scale - size.viewH) / 2);
  // + 0 turns -0 into 0.
  const x = clamp(s.x, -mx, mx) + 0;
  const y = clamp(s.y, -my, my) + 0;
  // The same object when nothing changed, so React skips the update.
  return scale === s.scale && x === s.x && y === s.y ? s : { scale, x, y };
};

/** Zooms by `factor`, keeping the image point under `at` where it is. */
export const zoomAt = (s: PanZoom, factor: number, at: PanZoomPoint, size: PanZoomSize): PanZoom => {
  const scale = clamp(s.scale * factor, 1, PAN_ZOOM_MAX);
  const f = scale / s.scale;
  return clampPanZoom({ scale, x: at.x - (at.x - s.x) * f, y: at.y - (at.y - s.y) * f }, size);
};

export const panBy = (s: PanZoom, dx: number, dy: number, size: PanZoomSize): PanZoom =>
  clampPanZoom({ scale: s.scale, x: s.x + dx, y: s.y + dy }, size);

/** Two fingers moving from `a0`, `b0` to `a1`, `b1`: zooms by their spread and follows their middle. */
export const pinch = (s: PanZoom, a0: PanZoomPoint, b0: PanZoomPoint, a1: PanZoomPoint, b1: PanZoomPoint, size: PanZoomSize): PanZoom => {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const scale = clamp(s.scale * (d0 > 0 ? d1 / d0 : 1), 1, PAN_ZOOM_MAX);
  const f = scale / s.scale;
  return clampPanZoom({ scale, x: m1.x - (m0.x - s.x) * f, y: m1.y - (m0.y - s.y) * f }, size);
};

/** Zoom factor of a wheel event. Trackpad pinches (`ctrlKey`) come in small steps. */
export const wheelFactor = (e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number => {
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  return Math.exp(-clamp(px, -400, 400) * (e.ctrlKey && Math.abs(px) < 50 ? 0.01 : 0.0015));
};

/** Zoomed in far enough to count: a double tap then zooms out again. */
export const isZoomed = (s: PanZoom) => s.scale > 1.01;

/** What a key does: zoom, reset, or pan (only when zoomed in); null leaves the key to others. */
export const panZoomKey = (key: string, s: PanZoom): { zoom: number } | { reset: true } | { pan: [number, number] } | null => {
  if (key === "+" || key === "=") return { zoom: PAN_ZOOM_STEP };
  if (key === "-") return { zoom: 1 / PAN_ZOOM_STEP };
  if (key === "0") return { reset: true };
  if (!isZoomed(s)) return null;
  const d = 60;
  if (key === "ArrowLeft") return { pan: [d, 0] };
  if (key === "ArrowRight") return { pan: [-d, 0] };
  if (key === "ArrowUp") return { pan: [0, d] };
  if (key === "ArrowDown") return { pan: [0, -d] };
  return null;
};
