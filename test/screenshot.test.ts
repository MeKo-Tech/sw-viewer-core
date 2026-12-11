// Labels drawn into a screenshot, on a fake canvas.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeScreenshot } from "../src/three/screenshot.ts";

/** Draws one label and returns the calls the 2D context got. */
const draw = (methods: string[]) => {
  const calls: [string, ...unknown[]][] = [];
  const context = Object.fromEntries(
    ["drawImage", "scale", "beginPath", "fill", "stroke", "fillText", ...methods].map((m) => [m, (...args: unknown[]) => calls.push([m, ...args])]),
  );
  const ownerDocument = {
    createElement: () => ({ getContext: () => context }),
    defaultView: { getComputedStyle: () => ({ borderRadius: "4px", borderTopWidth: "0px" }) },
  };
  const box = (left: number, top: number, width: number, height: number) => () => ({ left, top, width, height });
  const canvas = { ownerDocument, width: 200, height: 100, getBoundingClientRect: box(10, 10, 100, 50) };
  const label = { getBoundingClientRect: box(20, 30, 40, 16), classList: { contains: () => false }, textContent: "20.00" };
  composeScreenshot(canvas as unknown as HTMLCanvasElement, { querySelectorAll: () => [label] } as unknown as HTMLElement);
  return calls;
};

describe("composeScreenshot", () => {
  it("draws the labels with round corners", () => {
    const calls = draw(["roundRect", "rect"]);
    assert.deepEqual(calls.find(([m]) => m === "roundRect"), ["roundRect", 10, 20, 40, 16, 4]);
    assert.deepEqual(calls.at(-1), ["fillText", "20.00", 30, 28]);
    assert.ok(!calls.some(([m]) => m === "rect"));
  });

  it("draws them with square corners where the browser has no roundRect", () => {
    const calls = draw(["rect"]);
    assert.deepEqual(calls.find(([m]) => m === "rect"), ["rect", 10, 20, 40, 16]);
    assert.ok(calls.some(([m]) => m === "fill"));
  });
});
