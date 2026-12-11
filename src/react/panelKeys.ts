// The panel's keyboard handling next to dialogs and shortcuts of the app around it.

import { escapeClears, shouldIgnore } from "./shortcuts.ts";
import { isFullscreen } from "./useFullscreen.ts";

/** Escape this soon after full screen ended is the press that ended it. */
const FULLSCREEN_PRESS_MS = 300;

/**
 * Calls `cancel` on Escape in the panel: with the focus inside it, or with the focus
 * nowhere or on something around it (a dialog) after the last press was in the panel. When
 * `cancel` returns true, nobody else gets the key. Returns the clean-up.
 *
 * Listens on the window's capture phase, because dialogs of the app around it close from
 * there (Radix on the document, Ant Design on the window or the dialog). Panels do not get in
 * each other's way: the focus or the last press is in one of them only.
 */
export const listenForEscape = (view: EventTarget, panel: HTMLElement, cancel: () => boolean): (() => void) => {
  let pressed = false;
  let consumed = false;
  let fullscreenEnd = Number.NEGATIVE_INFINITY;
  let wasFullscreen = false;

  const onPointerDown = (e: Event) => {
    pressed = e.composedPath().includes(panel);
  };
  const onFullscreen = (e: Event) => {
    const now = isFullscreen(panel);
    if (wasFullscreen && !now) fullscreenEnd = e.timeStamp;
    wasFullscreen = now;
  };
  const onKeyDown = (event: Event) => {
    const e = event as KeyboardEvent;
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const path = e.composedPath();
    const target = path[0] as Node;
    const inside = path.includes(panel);
    if (!inside && !(pressed && target.contains?.(panel))) return;
    const consume = () => {
      consumed = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Holding the key does not go on to close the dialog.
    if (e.repeat) {
      if (consumed) consume();
      return;
    }
    consumed = false;
    if (e.timeStamp - fullscreenEnd < FULLSCREEN_PRESS_MS) consume();
    // The field empties itself; dialogs heed `defaultPrevented` or never see the event.
    else if (inside && escapeClears(target)) e.preventDefault();
    else if (cancel()) consume();
  };

  view.addEventListener("pointerdown", onPointerDown, { capture: true });
  view.addEventListener("fullscreenchange", onFullscreen, { capture: true });
  view.addEventListener("keydown", onKeyDown, { capture: true });
  return () => {
    view.removeEventListener("pointerdown", onPointerDown, { capture: true });
    view.removeEventListener("fullscreenchange", onFullscreen, { capture: true });
    view.removeEventListener("keydown", onKeyDown, { capture: true });
  };
};

/** Elements that use the arrow keys themselves: fields, selects and sliders. */
export const usesArrowKeys = (target: EventTarget | null): boolean => {
  if (shouldIgnore(target)) return true;
  const el = target as Partial<HTMLInputElement> | null;
  return el?.tagName?.toLowerCase() === "input" && (el.type === "range" || el.type === "radio");
};
