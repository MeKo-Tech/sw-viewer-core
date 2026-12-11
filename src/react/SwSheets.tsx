// Gallery of the sheet images of a drawing, with the 3D model as the first entry, and
// the large view of one sheet with zoom and pan.

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { SwSheet } from "../types.ts";
import { cx } from "./helpers.ts";
import { FitIcon, Icon } from "./icons.tsx";
import { type DeepPartial, defaultSheetsLabels, mergeLabels, sheetName, type SwSheetsLabels } from "./labels.ts";
import { type SwZoomDirection, type SwZoomVia, usePanZoom } from "./usePanZoom.ts";

const NO_URLS: string[] = [];

/** Object URLs for the sheet PNGs, revoked when the sheets change or on unmount. */
export const useSheetUrls = (sheets: readonly SwSheet[] | undefined): string[] => {
  const [made, setMade] = useState<{ sheets?: readonly SwSheet[]; urls: string[] }>({ urls: NO_URLS });
  useEffect(() => {
    if (!sheets?.length) return;
    const list = sheets.map((s) => URL.createObjectURL(new Blob([s.image as Uint8Array<ArrayBuffer>], { type: "image/png" })));
    setMade({ sheets, urls: list });
    return () => {
      for (const u of list) URL.revokeObjectURL(u);
    };
  }, [sheets]);
  // URLs of earlier sheets are revoked.
  return made.sheets === sheets ? made.urls : NO_URLS;
};

export interface SwSheetsProps {
  sheets: readonly SwSheet[];
  /** Selected sheet index, or null for the 3D model. */
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** Offer the 3D model entry (default true). */
  hasModel?: boolean;
  /** Precomputed object URLs (from `useSheetUrls`), to share them with a large view. */
  urls?: readonly string[];
  labels?: DeepPartial<SwSheetsLabels>;
  /** Show the title (default true). */
  header?: boolean;
  className?: string;
}

export function SwSheets({ sheets, selected, onSelect, hasModel = true, urls: given, labels: partial, header = true, className }: SwSheetsProps) {
  const L = mergeLabels(defaultSheetsLabels, partial);
  const own = useSheetUrls(given ? undefined : sheets);
  const urls = given ?? own;
  return (
    <section className={cx("sw-sheets", className)} aria-label={L.title}>
      {header ? (
        <header className="sw-section-header">
          <h3 className="sw-title">{L.title}</h3>
        </header>
      ) : null}
      <div className="sw-sheet-list" role="group" aria-label={L.title}>
        {hasModel ? (
          <button type="button" className="sw-sheet-thumb sw-sheet-model" aria-pressed={selected === null} onClick={() => onSelect(null)}>
            <svg className="sw-sheet-cube" viewBox="0 0 40 30" aria-hidden="true">
              <path d="M20 4 31 9.5v11L20 26 9 20.5v-11Z M9 9.5 20 15l11-5.5 M20 15v11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span className="sw-sheet-name">{L.model}</span>
          </button>
        ) : null}
        {sheets.map((s, i) => (
          <button key={i} type="button" className="sw-sheet-thumb" aria-pressed={selected === i} onClick={() => onSelect(i)}>
            {urls[i] ? <img src={urls[i]} alt="" /> : null}
            <span className="sw-sheet-name">{sheetName(L, s.name, i)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export interface SwZoomImageProps {
  src: string;
  alt: string;
  labels?: DeepPartial<Pick<SwSheetsLabels, "zoomIn" | "zoomOut" | "zoomReset">>;
  /** Zoomed by a button, a key or a gesture; a whole wheel or pinch gesture reports once. */
  onZoom?: (direction: SwZoomDirection, via: SwZoomVia) => void;
  /** The browser cannot show the image. */
  onError?: () => void;
  className?: string;
}

/**
 * An image filling its positioned parent: wheel, pinch and double tap zoom, dragging
 * and the arrow keys pan, plus buttons. Give it a `key` per image so each starts fitted.
 */
export function SwZoomImage({ src, alt, labels: partial, onZoom, onError, className }: SwZoomImageProps) {
  const L = mergeLabels<Pick<SwSheetsLabels, "zoomIn" | "zoomOut" | "zoomReset">>(defaultSheetsLabels, partial);
  const viewRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const { scale, zoomed, atMax, transform, zoomIn, zoomOut, reset, handlers } = usePanZoom(viewRef, imgRef, onZoom);
  const button = (label: string, off: boolean, run: () => void, icon: ReactNode) => (
    <button type="button" className="sw-btn sw-btn-icon" aria-label={label} title={label} aria-disabled={off || undefined} onClick={off ? undefined : run}>
      {icon}
    </button>
  );
  return (
    <div className={cx("sw-sheet-view", className)}>
      <div ref={viewRef} className="sw-sheet-canvas" data-zoomed={zoomed ? "" : undefined} tabIndex={0} role="group" aria-label={alt} {...handlers}>
        <img ref={imgRef} src={src} alt={alt} draggable={false} style={{ transform }} onError={onError} />
      </div>
      <div className="sw-zoom">
        {button(L.zoomOut, scale <= 1, zoomOut, <Icon path="M5 12h14" />)}
        {button(L.zoomReset, !zoomed, reset, <FitIcon />)}
        {button(L.zoomIn, atMax, zoomIn, <Icon path="M5 12h14 M12 5v14" />)}
      </div>
    </div>
  );
}

export interface SwSheetViewProps {
  sheets: readonly SwSheet[];
  /** Object URLs of the sheet images (from `useSheetUrls`). */
  urls: readonly string[];
  /** Index of the sheet to show. */
  index: number;
  labels?: DeepPartial<SwSheetsLabels>;
  onZoom?: SwZoomImageProps["onZoom"];
  /** The browser cannot show the sheet's image. */
  onError?: SwZoomImageProps["onError"];
  className?: string;
}

/** A sheet image filling its positioned parent, e.g. over the 3D view. Renders nothing until its URL exists. */
export function SwSheetView({ sheets, urls, index, labels: partial, onZoom, onError, className }: SwSheetViewProps) {
  const L = mergeLabels(defaultSheetsLabels, partial);
  const url = urls[index];
  if (!url) return null;
  return <SwZoomImage key={url} src={url} alt={sheetName(L, sheets[index]?.name, index)} labels={L} onZoom={onZoom} onError={onError} className={className} />;
}
