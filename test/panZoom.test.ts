// Zoom and pan of the sheet image (pure maths).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampPanZoom, isZoomed, PAN_ZOOM_FIT, PAN_ZOOM_MAX, panBy, panZoomKey, pinch, type PanZoom, wheelFactor, zoomAt } from "../src/react/panZoom.ts";

// A wide view with a square image fitted into its height.
const size = { viewW: 800, viewH: 400, contentW: 400, contentH: 400 };
/** The image point (from its centre, at scale 1) under a view point. */
const under = (s: PanZoom, p: { x: number; y: number }) => [(p.x - s.x) / s.scale, (p.y - s.y) / s.scale];
const close = (a: number[], b: number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} != ${b}`));

describe("pan and zoom", () => {
  it("zooms around the pointer", () => {
    const at = { x: 100, y: -50 };
    const s = zoomAt(PAN_ZOOM_FIT, 4, at, size);
    assert.equal(s.scale, 4);
    close(under(s, at), [100, -50]);
    const t = zoomAt(s, 1.25, { x: -20, y: 30 }, size);
    close(under(t, { x: -20, y: 30 }), under(s, { x: -20, y: 30 }));
  });

  it("stays between fitted and the maximum, and returns to the middle", () => {
    assert.equal(zoomAt(PAN_ZOOM_FIT, 1000, { x: 0, y: 0 }, size).scale, PAN_ZOOM_MAX);
    const s = zoomAt(PAN_ZOOM_FIT, 5, { x: 150, y: 150 }, size);
    assert.deepEqual(zoomAt(s, 0.01, { x: 300, y: -100 }, size), PAN_ZOOM_FIT);
  });

  it("pans no further than the image's edge", () => {
    const s = { scale: 3, x: 0, y: 0 };
    // 1200 px wide in 800, 1200 high in 400.
    assert.deepEqual(panBy(s, 9999, -9999, size), { scale: 3, x: 200, y: -400 });
    // At scale 2 the image is as wide as the view: only vertical panning.
    assert.deepEqual(panBy({ scale: 2, x: 0, y: 0 }, 50, 50, size), { scale: 2, x: 0, y: 50 });
    assert.deepEqual(panBy(PAN_ZOOM_FIT, -30, 30, size), PAN_ZOOM_FIT);
  });

  it("keeps the state object when there is nothing to clamp", () => {
    const s = { scale: 3, x: 10, y: -20 };
    assert.equal(clampPanZoom(s, size), s);
    assert.deepEqual(clampPanZoom({ scale: 3, x: 500, y: 0 }, size), { scale: 3, x: 200, y: 0 });
    // Not loaded yet.
    assert.deepEqual(clampPanZoom(s, { viewW: 0, viewH: 0, contentW: 0, contentH: 0 }), { scale: 3, x: 0, y: 0 });
  });

  it("a pinch zooms by the spread and follows the fingers", () => {
    const s = { scale: 3, x: 0, y: 0 };
    const t = pinch(s, { x: -20, y: 0 }, { x: 20, y: 0 }, { x: -10, y: 10 }, { x: 50, y: 10 }, size);
    assert.equal(t.scale, 4.5);
    close(under(t, { x: 20, y: 10 }), under(s, { x: 0, y: 0 }));
    const same = { x: 5, y: 5 };
    assert.equal(pinch(s, same, same, same, same, size).scale, 3);
  });

  it("turns the wheel into a factor, in pixels or lines, limited", () => {
    const w = (deltaY: number, deltaMode = 0, ctrlKey = false) => wheelFactor({ deltaY, deltaMode, ctrlKey });
    assert.ok(w(-100) > 1 && w(100) < 1);
    assert.ok(Math.abs(w(-100) * w(100) - 1) < 1e-12);
    assert.equal(w(3, 1), w(48));
    assert.ok(w(-5, 0, true) > w(-5), "a trackpad pinch zooms faster");
    assert.ok(w(-1e9) < 2);
  });

  it("takes arrow keys only when zoomed in", () => {
    assert.equal(panZoomKey("ArrowLeft", PAN_ZOOM_FIT), null);
    assert.deepEqual(panZoomKey("ArrowLeft", { scale: 2, x: 0, y: 0 }), { pan: [60, 0] });
    assert.ok("zoom" in panZoomKey("+", PAN_ZOOM_FIT)!);
    assert.deepEqual(panZoomKey("0", PAN_ZOOM_FIT), { reset: true });
    assert.equal(panZoomKey("f", PAN_ZOOM_FIT), null);
    assert.equal(isZoomed(PAN_ZOOM_FIT), false);
  });
});
