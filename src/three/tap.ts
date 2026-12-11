// Tells taps and clicks from drags and pinches. Plain data, testable in Node.

/** How far (CSS px) the pointer may wander during a tap. */
export const TAP_TOLERANCE = { mouse: 4, touch: 10 } as const;

/** The part of a PointerEvent the tracker looks at. */
export type SwTapEvent = Pick<PointerEvent, "pointerId" | "pointerType" | "isPrimary" | "button" | "clientX" | "clientY">;

/**
 * Feed it every pointer event of one element. Only the primary pointer with the primary
 * button taps; moving past the tolerance or a second pointer cancels it.
 */
export class SwTapTracker {
  private start: { id: number; x: number; y: number; tolerance: number } | null = null;

  down(ev: SwTapEvent) {
    // A second finger is not primary: the gesture is a pinch or a pan now.
    this.start =
      ev.isPrimary && ev.button === 0
        ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY, tolerance: ev.pointerType === "mouse" ? TAP_TOLERANCE.mouse : TAP_TOLERANCE.touch }
        : null;
  }

  move(ev: SwTapEvent) {
    if (this.start?.id === ev.pointerId && this.wandered(ev)) this.start = null;
  }

  /** true when this pointerup ends a tap. */
  up(ev: SwTapEvent) {
    const tap = this.start?.id === ev.pointerId && ev.button === 0 && !this.wandered(ev);
    this.start = null;
    return tap;
  }

  cancel() {
    this.start = null;
  }

  private wandered(ev: SwTapEvent) {
    const s = this.start!;
    return Math.hypot(ev.clientX - s.x, ev.clientY - s.y) > s.tolerance;
  }
}
