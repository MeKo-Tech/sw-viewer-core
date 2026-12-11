// Escape between the panel and the dialogs around it, with a fake element tree: Node has
// events but no DOM.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listenForEscape, usesArrowKeys } from "../src/react/panelKeys.ts";

interface El {
  name: string;
  parent?: El;
  tagName?: string;
  type?: string;
  value?: string;
  fullscreen?: boolean;
  contains: (other: unknown) => boolean;
  matches: () => boolean;
}

const el = (name: string, parent?: El, props: Partial<El> = {}): El => {
  const self: El = {
    name,
    parent,
    contains: (other) => pathOf(other as El).includes(self),
    matches: () => !!self.fullscreen,
    ...props,
  };
  return self;
};
const pathOf = (e: El): El[] => (e.parent ? [e, ...pathOf(e.parent)] : [e]);

const setup = () => {
  const body = el("body");
  const dialog = el("dialog", body);
  const panel = el("panel", dialog);
  const other = el("other", dialog);
  return { body, dialog, panel, other, inside: el("button", panel), outside: el("close", dialog) };
};

/** Dispatches on the window; `reached` tells whether a listener added later (a dialog's) got it. */
const send = (view: EventTarget, type: string, target: El, props: object = {}) => {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, "composedPath", { value: () => pathOf(target) });
  for (const [k, value] of Object.entries(props)) Object.defineProperty(e, k, { value });
  let reached = false;
  const host = () => {
    reached = true;
  };
  view.addEventListener(type, host);
  view.dispatchEvent(e);
  view.removeEventListener(type, host);
  return { reached, prevented: e.defaultPrevented };
};
const escape = (view: EventTarget, target: El, props: object = {}) => send(view, "keydown", target, { key: "Escape", ...props });

const PASSED = { reached: true, prevented: false };
const TAKEN = { reached: false, prevented: true };
const asElement = (e: El) => e as unknown as HTMLElement;

describe("listenForEscape", () => {
  it("takes the key only while there is something to cancel", () => {
    const { panel, inside } = setup();
    const view = new EventTarget();
    let open = 2;
    const stop = listenForEscape(view, asElement(panel), () => open-- > 0);
    assert.deepEqual(escape(view, inside), TAKEN);
    assert.deepEqual(escape(view, inside), TAKEN);
    assert.deepEqual(escape(view, inside), PASSED);
    open = 1;
    assert.deepEqual(escape(view, inside, { key: "Enter" }), PASSED);
    assert.deepEqual(escape(view, inside, { ctrlKey: true }), PASSED);
    stop();
    assert.deepEqual(escape(view, inside), PASSED);
    assert.equal(open, 1);
  });

  it("follows the last press when the focus is around the panel, never when it is elsewhere", () => {
    const { panel, inside, outside, body, dialog } = setup();
    const view = new EventTarget();
    listenForEscape(view, asElement(panel), () => true);
    for (const t of [body, dialog, outside]) assert.deepEqual(escape(view, t), PASSED, t.name);
    send(view, "pointerdown", inside);
    assert.deepEqual(escape(view, body), TAKEN);
    assert.deepEqual(escape(view, dialog), TAKEN);
    assert.deepEqual(escape(view, outside), PASSED);
    send(view, "pointerdown", outside);
    assert.deepEqual(escape(view, body), PASSED);
  });

  it("several panels do not fight", () => {
    const { panel, other, inside, body } = setup();
    const view = new EventTarget();
    const calls: string[] = [];
    listenForEscape(view, asElement(panel), () => !!calls.push("a"));
    listenForEscape(view, asElement(other), () => !!calls.push("b"));
    escape(view, inside);
    escape(view, el("x", other));
    send(view, "pointerdown", el("x", other));
    escape(view, body);
    escape(view, inside);
    assert.deepEqual(calls, ["a", "b", "b", "a"]);
  });

  it("leaves a search field with text to the field, but marks the key as used", () => {
    const { panel } = setup();
    const view = new EventTarget();
    let cancelled = 0;
    listenForEscape(view, asElement(panel), () => !!++cancelled);
    const field = el("search", panel, { tagName: "INPUT", type: "search", value: "x" });
    assert.deepEqual(escape(view, field), { reached: true, prevented: true });
    assert.equal(cancelled, 0);
    field.value = "";
    assert.deepEqual(escape(view, field), TAKEN);
  });

  it("a held key cancels one thing and does not reach the dialog", () => {
    const { panel, inside } = setup();
    const view = new EventTarget();
    let open = 1;
    listenForEscape(view, asElement(panel), () => open-- > 0);
    assert.deepEqual(escape(view, inside), TAKEN);
    assert.deepEqual(escape(view, inside, { repeat: true }), TAKEN);
    assert.equal(open, 0);
    assert.deepEqual(escape(view, inside), PASSED);
    assert.deepEqual(escape(view, inside, { repeat: true }), PASSED);
  });

  it("the press that ended full screen is not passed on", () => {
    const { panel, inside } = setup();
    const view = new EventTarget();
    listenForEscape(view, asElement(panel), () => false);
    panel.fullscreen = true;
    send(view, "fullscreenchange", panel, { timeStamp: 1000 });
    panel.fullscreen = false;
    send(view, "fullscreenchange", panel, { timeStamp: 5000 });
    assert.deepEqual(escape(view, inside, { timeStamp: 5010 }), TAKEN);
    assert.deepEqual(escape(view, inside, { timeStamp: 6000 }), PASSED);
  });
});

it("usesArrowKeys: fields, selects and sliders, not buttons or the canvas", () => {
  const t = (tagName: string, type?: string) => usesArrowKeys({ tagName, type } as unknown as EventTarget);
  for (const x of [t("INPUT", "text"), t("INPUT", "search"), t("INPUT", "range"), t("INPUT", "radio"), t("SELECT"), t("TEXTAREA")]) assert.ok(x);
  for (const x of [t("INPUT", "checkbox"), t("BUTTON"), t("CANVAS"), usesArrowKeys(null)]) assert.ok(!x);
});
