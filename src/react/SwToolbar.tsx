// Toolbar for the viewer: views, visibility, edges, colour and display mode, measure
// modes, section menu, screenshot and full screen. Every control is optional: it
// renders only when its handler is given.

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { MEASURE_MODES, type SwMeasureMode } from "../three/measureModel.ts";
import { type SwAxis, type SwBox, type SwSectionSpec, sectionRange } from "../three/section.ts";
import type { SwStandardView } from "../three/viewCube.ts";
import type { SwColorMode } from "../three/viewer.ts";
import type { SwDisplayMode } from "../types.ts";
import { cx, sliderStep, stopArrowKeys } from "./helpers.ts";
import { FitIcon, FitSelectionIcon, FullscreenIcon, IsolateIcon, ScreenshotIcon, ShadedIcon, ShowAllIcon, WireframeIcon, XrayIcon } from "./icons.tsx";
import { type DeepPartial, defaultToolbarLabels, mergeLabels, type SwToolbarLabels } from "./labels.ts";

const AXES: SwAxis[] = ["x", "y", "z"];
const VIEWS: SwStandardView[] = ["front", "top", "right", "iso"];
const DISPLAY_MODES: [SwDisplayMode, () => ReactNode][] = [
  ["shaded", ShadedIcon],
  ["xray", XrayIcon],
  ["wireframe", WireframeIcon],
];

export interface SwToolbarProps {
  labels?: DeepPartial<SwToolbarLabels>;
  edges?: boolean;
  onEdgesChange?: (edges: boolean) => void;
  colorMode?: SwColorMode;
  /** Shows the "colour by part" toggle (assemblies). */
  onColorModeChange?: (mode: SwColorMode) => void;
  displayMode?: SwDisplayMode;
  /** Shows the display mode buttons (shaded, X-ray, wireframe). */
  onDisplayModeChange?: (mode: SwDisplayMode) => void;
  measureMode?: SwMeasureMode | null;
  /** Shows the measure group. Off is null. */
  onMeasureModeChange?: (mode: SwMeasureMode | null) => void;
  section?: SwSectionSpec | null;
  /** Shows the section menu. */
  onSectionChange?: (section: SwSectionSpec | null) => void;
  /** Model box, for the section slider (e.g. from `result.stats` or `viewer.getBox()`). */
  box?: SwBox | null;
  /** Shows "Through axis" / "On face"; the caller starts `viewer.pickSectionTarget(kind)`. */
  onPickSection?: (kind: "face" | "cylinder") => void;
  /** Set while a section pick is pending, to show its hint. */
  sectionPicking?: "face" | "cylinder" | null;
  onCancelPick?: () => void;
  /** Section menu open (controlled), e.g. to close it on Escape anywhere in the panel. */
  sectionOpen?: boolean;
  /** The menu's button, Escape inside it or a click outside asks to open or close it. */
  onSectionOpenChange?: (open: boolean) => void;
  /** A component is selected: enables "fit selection" and "isolate". */
  hasSelection?: boolean;
  /** Shows "fit selection". */
  onFitSelection?: () => void;
  /** Shows "isolate". */
  onIsolate?: () => void;
  /** Something is hidden: enables "show all". */
  hasHidden?: boolean;
  /** Shows "show all". */
  onShowAll?: () => void;
  /** Shows the screenshot button. */
  onScreenshot?: () => void;
  fullscreen?: boolean;
  /** Shows the full screen toggle. */
  onFullscreenChange?: (fullscreen: boolean) => void;
  /** Shows the view buttons. */
  onView?: (view: SwStandardView) => void;
  onResetView?: () => void;
  /** Standard views offered as buttons (default front, top, right, iso). */
  views?: readonly SwStandardView[];
  /** Number formatting locale of the slider value. */
  locale?: string;
  className?: string;
  /** Extra controls at the end. */
  children?: ReactNode;
}

const Toggle = (props: { pressed: boolean; onClick: () => void; title?: string; children: ReactNode }) => (
  <button type="button" className="sw-btn" aria-pressed={props.pressed} title={props.title} onClick={props.onClick}>
    {props.children}
  </button>
);

interface IconButtonProps {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  /** Stays focusable, so a button that disables itself does not drop the focus. */
  disabled?: boolean;
  children: ReactNode;
}

const IconButton = ({ label, onClick, pressed, disabled, children }: IconButtonProps) => (
  <button
    type="button"
    className="sw-btn sw-btn-icon"
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    aria-disabled={disabled || undefined}
    onClick={disabled ? undefined : onClick}
  >
    {children}
  </button>
);

/** The drop-down of the section tools. Closes on Escape inside it and on a click elsewhere. */
function SectionMenu(props: { label: string; active: boolean; open: boolean; keepOpen: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  const { label, active, open, keepOpen, onOpenChange, children } = props;
  const rootRef = useRef<HTMLDetailsElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const changeRef = useRef(onOpenChange);
  useEffect(() => {
    changeRef.current = onOpenChange;
  });

  useEffect(() => {
    if (!open || keepOpen) return;
    let from: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      from = rootRef.current && !e.composedPath().includes(rootRef.current) ? { x: e.clientX, y: e.clientY } : null;
    };
    // Dragging the model keeps the menu open: the section is adjusted while turning it.
    const up = (e: PointerEvent) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) changeRef.current(false);
      from = null;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
    };
  }, [open, keepOpen]);

  // The button may sit anywhere in a wrapped toolbar: keep the menu inside the toolbar.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const body = bodyRef.current;
      const bar = body?.closest(".sw-toolbar");
      if (!body || !bar) return;
      body.style.translate = "";
      const b = body.getBoundingClientRect();
      const t = bar.getBoundingClientRect();
      const x = Math.max(Math.min(0, t.right - 4 - b.right), t.left + 4 - b.left);
      body.style.translate = `${x}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    onOpenChange(false);
    rootRef.current?.querySelector("summary")?.focus();
  };

  return (
    <details ref={rootRef} className="sw-menu" open={open} onKeyDown={onKeyDown}>
      <summary
        className="sw-btn"
        data-active={active ? "" : undefined}
        onClick={(e) => {
          e.preventDefault();
          onOpenChange(!open);
        }}
      >
        {label}
      </summary>
      <div ref={bodyRef} className="sw-menu-body">
        {children}
      </div>
    </details>
  );
}

export function SwToolbar({
  labels: partial,
  edges,
  onEdgesChange,
  colorMode,
  onColorModeChange,
  displayMode = "shaded",
  onDisplayModeChange,
  measureMode = null,
  onMeasureModeChange,
  section = null,
  onSectionChange,
  box,
  onPickSection,
  sectionPicking = null,
  onCancelPick,
  sectionOpen,
  onSectionOpenChange,
  hasSelection = false,
  onFitSelection,
  onIsolate,
  hasHidden = false,
  onShowAll,
  onScreenshot,
  fullscreen = false,
  onFullscreenChange,
  onView,
  onResetView,
  views = VIEWS,
  locale,
  className,
  children,
}: SwToolbarProps) {
  const L = mergeLabels(defaultToolbarLabels, partial);
  const [ownOpen, setOwnOpen] = useState(false);
  const setOpen = (open: boolean) => {
    setOwnOpen(open);
    onSectionOpenChange?.(open);
  };
  const range = section && box ? sectionRange(section, box) : null;
  const offset =
    section?.offset ?? (section?.kind === "axis" && box ? (box.min[AXES.indexOf(section.axis)] + box.max[AXES.indexOf(section.axis)]) / 2 : 0);
  const setSection = (patch: Partial<SwSectionSpec>) => section && onSectionChange?.({ ...section, ...patch } as SwSectionSpec);
  const axisCenter = (a: SwAxis) => (box ? (box.min[AXES.indexOf(a)] + box.max[AXES.indexOf(a)]) / 2 : 0);

  return (
    <div role="toolbar" aria-label={L.toolbar} className={cx("sw-toolbar", className)}>
      {onResetView || onView || onFitSelection ? (
        <div className="sw-group" role="group" aria-label={L.views}>
          {onResetView ? (
            <IconButton label={L.resetView} onClick={onResetView}>
              <FitIcon />
            </IconButton>
          ) : null}
          {onFitSelection ? (
            <IconButton label={L.fitSelection} disabled={!hasSelection} onClick={onFitSelection}>
              <FitSelectionIcon />
            </IconButton>
          ) : null}
          {onView
            ? views.map((v) => (
                <button key={v} type="button" className="sw-btn" onClick={() => onView(v)}>
                  {L.viewNames[v]}
                </button>
              ))
            : null}
        </div>
      ) : null}

      {onIsolate || onShowAll ? (
        <div className="sw-group">
          {onIsolate ? (
            <IconButton label={L.isolate} disabled={!hasSelection} onClick={onIsolate}>
              <IsolateIcon />
            </IconButton>
          ) : null}
          {onShowAll ? (
            <IconButton label={L.showAll} disabled={!hasHidden} onClick={onShowAll}>
              <ShowAllIcon />
            </IconButton>
          ) : null}
        </div>
      ) : null}

      {onDisplayModeChange ? (
        <div className="sw-group" role="group" aria-label={L.displayMode}>
          {DISPLAY_MODES.map(([m, ModeIcon]) => (
            <IconButton key={m} label={L.displayModes[m]} pressed={displayMode === m} onClick={() => onDisplayModeChange(m)}>
              <ModeIcon />
            </IconButton>
          ))}
        </div>
      ) : null}

      {onEdgesChange || onColorModeChange ? (
        <div className="sw-group">
          {onEdgesChange ? (
            <Toggle pressed={!!edges} onClick={() => onEdgesChange(!edges)}>
              {L.edges}
            </Toggle>
          ) : null}
          {onColorModeChange ? (
            <Toggle pressed={colorMode === "part"} onClick={() => onColorModeChange(colorMode === "part" ? "file" : "part")}>
              {L.colorByPart}
            </Toggle>
          ) : null}
        </div>
      ) : null}

      {onMeasureModeChange ? (
        <div className="sw-group" role="group" aria-label={L.measure}>
          <span className="sw-group-label" aria-hidden="true">
            {L.measure}
          </span>
          {MEASURE_MODES.map((m) => (
            <Toggle key={m} pressed={measureMode === m} title={L.measureModeHints[m]} onClick={() => onMeasureModeChange(measureMode === m ? null : m)}>
              {L.measureModes[m]}
            </Toggle>
          ))}
        </div>
      ) : null}

      {onSectionChange ? (
        <SectionMenu label={L.section} active={!!section} open={sectionOpen ?? ownOpen} keepOpen={!!sectionPicking} onOpenChange={setOpen}>
          <div className="sw-group" role="group" aria-label={L.section}>
            <Toggle pressed={!section} onClick={() => onSectionChange(null)}>
              {L.sectionOff}
            </Toggle>
            {AXES.map((a) => (
              <Toggle
                key={a}
                pressed={section?.kind === "axis" && section.axis === a}
                onClick={() => onSectionChange({ kind: "axis", axis: a, offset: axisCenter(a), flip: section?.flip, contour: section?.contour })}
              >
                {L.sectionAxis[a]}
              </Toggle>
            ))}
            {onPickSection ? (
              <>
                <Toggle pressed={sectionPicking === "cylinder" || (!sectionPicking && section?.kind === "cylinder")} onClick={() => onPickSection("cylinder")}>
                  {L.sectionThroughAxis}
                </Toggle>
                <Toggle pressed={sectionPicking === "face" || (!sectionPicking && section?.kind === "face")} onClick={() => onPickSection("face")}>
                  {L.sectionOnFace}
                </Toggle>
              </>
            ) : null}
          </div>
          {sectionPicking ? (
            <p className="sw-hint" role="status">
              {L.sectionPickHint[sectionPicking]}{" "}
              {onCancelPick ? (
                <button type="button" className="sw-btn sw-btn-small" onClick={onCancelPick}>
                  {L.cancel}
                </button>
              ) : null}
            </p>
          ) : null}
          {section && range ? (
            <>
              <label className="sw-field">
                <span>{L.sectionOffset}</span>
                <input
                  type="range"
                  onKeyDown={stopArrowKeys}
                  min={Math.min(range[0], offset)}
                  max={Math.max(range[1], offset)}
                  step={sliderStep(range[0], range[1])}
                  value={offset}
                  onChange={(e) => setSection({ offset: Number(e.target.value) })}
                />
                <output>{`${offset.toLocaleString(locale, { maximumFractionDigits: 2 })} ${L.units.length}`}</output>
              </label>
              {section.kind === "cylinder" ? (
                <label className="sw-field">
                  <span>{L.sectionAngle}</span>
                  <input
                    type="range"
                    onKeyDown={stopArrowKeys}
                    min={0}
                    max={180}
                    step={1}
                    value={section.angle ?? 0}
                    onChange={(e) => setSection({ angle: Number(e.target.value) })}
                  />
                  <output>{`${(section.angle ?? 0).toLocaleString(locale)}${L.units.angle}`}</output>
                </label>
              ) : null}
              <div className="sw-group">
                <Toggle pressed={!!section.flip} onClick={() => setSection({ flip: !section.flip })}>
                  {L.sectionFlip}
                </Toggle>
                <Toggle pressed={section.contour !== false} onClick={() => setSection({ contour: section.contour === false })}>
                  {L.sectionContour}
                </Toggle>
              </div>
            </>
          ) : null}
        </SectionMenu>
      ) : null}

      {onScreenshot || onFullscreenChange ? (
        <div className="sw-group">
          {onScreenshot ? (
            <IconButton label={L.screenshot} onClick={onScreenshot}>
              <ScreenshotIcon />
            </IconButton>
          ) : null}
          {onFullscreenChange ? (
            <IconButton label={fullscreen ? L.exitFullscreen : L.fullscreen} onClick={() => onFullscreenChange(!fullscreen)}>
              <FullscreenIcon on={fullscreen} />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
