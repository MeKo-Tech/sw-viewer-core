// Keyboard shortcuts of the viewer panel as pure functions; the panel adds the listener.

import type { SwStandardView } from "../three/viewCube.ts";
import type { SwDisplayMode } from "../types.ts";

export type SwShortcut =
  | { type: "fit" }
  | { type: "edges" }
  | { type: "display-mode"; mode: SwDisplayMode }
  | { type: "isolate" }
  | { type: "show-all" }
  | { type: "view"; view: SwStandardView }
  | { type: "search" };

/** The views of the keys 1 to 7, in SolidWorks order. */
export const SHORTCUT_VIEWS: readonly SwStandardView[] = ["front", "back", "left", "right", "top", "bottom", "iso"];

/** Finds the search field of `SwComponentTree`, to focus it. */
export const TREE_SEARCH_SELECTOR = ".sw-tree-search";

const LETTERS: Readonly<Record<string, SwShortcut>> = {
  f: { type: "fit" },
  e: { type: "edges" },
  x: { type: "display-mode", mode: "xray" },
  w: { type: "display-mode", mode: "wireframe" },
  i: { type: "isolate" },
  a: { type: "show-all" },
};

export type SwShortcutEvent = Pick<KeyboardEvent, "key"> &
  Partial<Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "repeat" | "isComposing" | "defaultPrevented">>;

/** The shortcut a key press stands for, or null. Check `shouldIgnore(target)` first. */
export const shortcutOf = (e: SwShortcutEvent): SwShortcut | null => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing || e.defaultPrevented) return null;
  // "/" and the digits need Shift on some keyboard layouts; the letters never do.
  if (e.key === "/") return { type: "search" };
  if (/^[1-7]$/.test(e.key)) return { type: "view", view: SHORTCUT_VIEWS[Number(e.key) - 1] };
  if (e.shiftKey) return null;
  const letter = e.key.toLowerCase();
  return Object.hasOwn(LETTERS, letter) ? LETTERS[letter] : null;
};

/** Input types that take no text, so letter keys mean nothing to them. */
const TEXTLESS = new Set(["checkbox", "radio", "range", "button", "submit", "reset", "image", "color", "file"]);

interface ElementLike {
  tagName?: string;
  type?: string;
  value?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}

/**
 * true when keys typed into `target` are text: fields, selects and editable content,
 * but not checkboxes or sliders. Pass `event.composedPath()[0]` to see into shadow roots.
 */
export const shouldIgnore = (target: EventTarget | null | undefined): boolean => {
  const el = target as ElementLike | null | undefined;
  if (!el?.tagName) return false;
  if (el.isContentEditable) return true;
  if (/^(textbox|searchbox|combobox|spinbutton)$/.test(el.getAttribute?.("role") ?? "")) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === "input") return !TEXTLESS.has((el.type ?? "text").toLowerCase());
  return tag === "textarea" || tag === "select";
};

/**
 * true when Escape belongs to `target`: a search field with text in it, which Escape
 * empties. A listener that runs first should only call `preventDefault()` then, so that
 * no surrounding dialog closes.
 */
export const escapeClears = (target: EventTarget | null | undefined): boolean => {
  const el = target as ElementLike | null | undefined;
  return el?.tagName?.toLowerCase() === "input" && el.type === "search" && !!el.value;
};
