// Full screen for an element: the browser's own, or where it has none for elements (as on
// iPhones) a `data-fullscreen` attribute, which the panel's styles stretch over the page.

import { type RefObject, useEffect, useState } from "react";

/** The browser shows `el` full screen. Safe in browsers that do not know the selector. */
export const isFullscreen = (el: Element): boolean => {
  try {
    return el.matches(":fullscreen");
  } catch {
    return false;
  }
};

export interface SwFullscreen {
  fullscreen: boolean;
  /** Full screen only by the `data-fullscreen` attribute: the browser's Escape does not end it. */
  fallback: boolean;
  setFullscreen: (on: boolean) => void;
}

/** Full screen state of the element in `ref`; set `data-fullscreen` on it while `fallback`. */
export function useFullscreen(ref: RefObject<HTMLElement | null>): SwFullscreen {
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const doc = el.ownerDocument;
    const onChange = () => setNative(isFullscreen(el));
    doc.addEventListener("fullscreenchange", onChange);
    return () => doc.removeEventListener("fullscreenchange", onChange);
  }, [ref]);

  const setFullscreen = (on: boolean) => {
    const el = ref.current;
    if (!el) return;
    if (!on) {
      setFallback(false);
      if (isFullscreen(el)) el.ownerDocument.exitFullscreen().catch(() => {});
    } else if (el.ownerDocument.fullscreenEnabled) {
      // Refused, e.g. by a frame or without a user gesture.
      el.requestFullscreen().catch(() => setFallback(true));
    } else {
      setFallback(true);
    }
  };

  return { fullscreen: native || fallback, fallback, setFullscreen };
}
