// Rendering on demand and tap detection: plain state machines.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SwFrameScheduler } from "../src/three/frames.ts";
import { type SwTapEvent, SwTapTracker } from "../src/three/tap.ts";

const harness = (draw: (now: number) => boolean) => {
  const queue = new Map<number, (now: number) => void>();
  let next = 1;
  const frames = new SwFrameScheduler(
    draw,
    (fn) => {
      queue.set(next, fn);
      return next++;
    },
    (handle) => queue.delete(handle),
  );
  /** Runs the animation frames due now; returns how many there were. */
  const tick = (now = 0) => {
    const due = [...queue.values()];
    queue.clear();
    for (const fn of due) fn(now);
    return due.length;
  };
  return { frames, tick, pending: () => queue.size };
};

describe("SwFrameScheduler", () => {
  it("draws once per request burst and then rests", () => {
    let drawn = 0;
    const { frames, tick } = harness(() => (drawn++, false));
    frames.request();
    frames.request();
    assert.equal(tick(), 1);
    assert.equal(tick(), 0);
    assert.equal(drawn, 1);
    frames.request();
    tick();
    assert.equal(drawn, 2);
  });

  it("goes on while something moves", () => {
    let left = 3;
    const { frames, tick } = harness(() => --left > 0);
    frames.request();
    let n = 0;
    while (tick()) n++;
    assert.equal(n, 3);
  });

  it("keeps a request made while drawing", () => {
    let drawn = 0;
    const { frames, tick, pending } = harness(() => {
      if (!drawn++) frames.request();
      return false;
    });
    frames.request();
    tick();
    assert.equal(pending(), 1);
    tick();
    assert.equal(pending(), 0);
    assert.equal(drawn, 2);
  });

  it("recovers from a frame that throws", () => {
    let drawn = 0;
    const { frames, tick } = harness(() => {
      if (!drawn++) throw new Error("boom");
      return false;
    });
    frames.request();
    assert.throws(() => tick(), /boom/);
    frames.request();
    assert.equal(tick(), 1);
    assert.equal(drawn, 2);
  });

  it("flush draws at once instead of the pending frame", () => {
    const at: number[] = [];
    const { frames, pending } = harness((now) => (at.push(now), false));
    frames.request();
    frames.flush(42);
    assert.deepEqual(at, [42]);
    assert.equal(pending(), 0);
  });

  it("stops for good when disposed", () => {
    let drawn = 0;
    const { frames, pending } = harness(() => (drawn++, true));
    frames.request();
    frames.dispose();
    frames.request();
    frames.flush(0);
    assert.equal(pending(), 0);
    assert.equal(drawn, 0);
  });
});

const ev = (x: number, y: number, over: Partial<SwTapEvent> = {}): SwTapEvent => ({
  pointerId: 1,
  pointerType: "mouse",
  isPrimary: true,
  button: 0,
  clientX: x,
  clientY: y,
  ...over,
});

describe("SwTapTracker", () => {
  it("allows 4 px for a mouse and 10 px for a finger", () => {
    const t = new SwTapTracker();
    const taps = (dx: number, pointerType: string) => {
      t.down(ev(0, 0, { pointerType }));
      return t.up(ev(dx, 0, { pointerType }));
    };
    assert.equal(taps(4, "mouse"), true);
    assert.equal(taps(5, "mouse"), false);
    assert.equal(taps(10, "touch"), true);
    assert.equal(taps(11, "touch"), false);
  });

  it("a drag that comes back is no tap", () => {
    const t = new SwTapTracker();
    t.down(ev(0, 0));
    t.move(ev(30, 0));
    assert.equal(t.up(ev(0, 0)), false);
  });

  it("a second finger cancels, whichever lifts first", () => {
    const t = new SwTapTracker();
    const touch = { pointerType: "touch" };
    const second = { ...touch, pointerId: 2, isPrimary: false };
    t.down(ev(0, 0, touch));
    t.down(ev(50, 50, second));
    assert.equal(t.up(ev(50, 50, second)), false);
    assert.equal(t.up(ev(0, 0, touch)), false);
    // The next single tap counts again.
    t.down(ev(0, 0, touch));
    assert.equal(t.up(ev(0, 0, touch)), true);
  });

  it("other buttons, cancelled pointers and stray pointerups are no taps", () => {
    const t = new SwTapTracker();
    t.down(ev(0, 0, { button: 2 }));
    assert.equal(t.up(ev(0, 0, { button: 2 })), false);
    t.down(ev(0, 0));
    t.cancel();
    assert.equal(t.up(ev(0, 0)), false);
    assert.equal(t.up(ev(0, 0)), false);
  });
});
