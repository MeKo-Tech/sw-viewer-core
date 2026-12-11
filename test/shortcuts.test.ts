// Panel shortcuts: which key means what, and where keys are text (pure, no DOM).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeClears, shouldIgnore, shortcutOf } from "../src/react/shortcuts.ts";

const el = (tagName: string, props: object = {}) => ({ tagName, ...props }) as unknown as EventTarget;

describe("shortcutOf", () => {
  it("maps the letters, whatever the case", () => {
    assert.deepEqual(shortcutOf({ key: "f" }), { type: "fit" });
    assert.deepEqual(shortcutOf({ key: "E" }), { type: "edges" });
    assert.deepEqual(shortcutOf({ key: "x" }), { type: "display-mode", mode: "xray" });
    assert.deepEqual(shortcutOf({ key: "w" }), { type: "display-mode", mode: "wireframe" });
    assert.deepEqual(shortcutOf({ key: "i" }), { type: "isolate" });
    assert.deepEqual(shortcutOf({ key: "a" }), { type: "show-all" });
  });

  it("maps 1 to 7 to the views and / to the search, also with Shift", () => {
    assert.deepEqual(shortcutOf({ key: "1" }), { type: "view", view: "front" });
    assert.deepEqual(shortcutOf({ key: "7", shiftKey: true }), { type: "view", view: "iso" });
    assert.deepEqual(shortcutOf({ key: "/", shiftKey: true }), { type: "search" });
  });

  it("leaves other keys, chords, repeats and handled events alone", () => {
    for (const key of ["ArrowLeft", "Escape", "0", "8", "Enter", "constructor", "ä"]) assert.equal(shortcutOf({ key }), null, key);
    for (const mod of ["ctrlKey", "metaKey", "altKey", "shiftKey", "repeat", "isComposing", "defaultPrevented"]) {
      assert.equal(shortcutOf({ key: "f", [mod]: true }), null, mod);
    }
  });
});

describe("shouldIgnore", () => {
  it("is true where keys are text", () => {
    for (const t of [el("INPUT"), el("INPUT", { type: "search" }), el("TEXTAREA"), el("SELECT"), el("DIV", { isContentEditable: true }), el("DIV", { getAttribute: () => "textbox" })]) {
      assert.equal(shouldIgnore(t), true);
    }
  });

  it("is false on buttons, checkboxes, sliders and elsewhere", () => {
    for (const t of [el("BUTTON"), el("INPUT", { type: "checkbox" }), el("INPUT", { type: "range" }), el("CANVAS", { getAttribute: () => null }), null]) {
      assert.equal(shouldIgnore(t), false);
    }
  });

  it("escapeClears only a search field with text", () => {
    assert.equal(escapeClears(el("INPUT", { type: "search", value: "x" })), true);
    assert.equal(escapeClears(el("INPUT", { type: "search", value: "" })), false);
    assert.equal(escapeClears(el("INPUT", { type: "text", value: "x" })), false);
    assert.equal(escapeClears(null), false);
  });
});
