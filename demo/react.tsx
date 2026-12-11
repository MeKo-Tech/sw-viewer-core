// React demo: pick a SolidWorks file and show it in <SwViewerPanel> (toolbar, section,
// measuring, component tree, sheets, info). The language comes from swViewerLabels;
// "Touch" is a tablet set-up (drawer, 44 px targets, measuring off); "Dark" themes
// everything through --sw-* variables set on the app's root element; "No WebGL" shows what
// is left without it: a drawing's sheets or the thumbnail.

import { type CSSProperties, StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { swViewerLabels } from "../src/labels/index.ts";
import {
  type SwParseResult,
  type SwSidebarMode,
  type SwViewerAction,
  type SwViewerInstance,
  SwViewerPanel,
} from "../src/react/index.ts";
import "../src/react/sw-viewer.css";

const createWorker = () => new Worker(new URL("../src/worker.ts", import.meta.url), { type: "module" });

declare global {
  interface Window {
    __swViewer?: SwViewerInstance | null;
    __swResult?: SwParseResult;
    __swActions?: SwViewerAction[];
    __swErrors?: string[];
  }
}

const LOCALES = { "en-US": "English", "de-DE": "Deutsch", "es-ES": "Español" };

// "No WebGL": viewers created while this is set fail, as in a browser without it.
let noWebgl = false;
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
  return noWebgl && type.startsWith("webgl") ? null : Reflect.apply(getContext, this, [type, ...rest]);
} as typeof getContext;

/** A dark theme: the --sw-* variables on the app root reach every block, the cube included. */
const dark = {
  "--sw-fg": "#e5e7eb",
  "--sw-muted": "#9ca3af",
  "--sw-bg": "#111827",
  "--sw-bg-subtle": "#1f2937",
  "--sw-border": "#374151",
  "--sw-border-hover": "#4b5563",
  "--sw-accent": "#60a5fa",
  "--sw-accent-bg": "#1e3a5f",
  "--sw-overlay-bg": "rgb(17 24 39 / 0.8)",
  "--sw-cube-face": "#e5e7eb",
  "--sw-cube-edge": "#cbd5e1",
  "--sw-cube-corner": "#94a3b8",
  background: "#111827",
  color: "#e5e7eb",
} as CSSProperties;

const touch = { "--sw-control-size": "44px", "--sw-checkbox-size": "20px", "--sw-font": "15px/1.4 system-ui, sans-serif" } as CSSProperties;

function App() {
  const [file, setFile] = useState<File | null>(null);
  const [locale, setLocale] = useState("en-US");
  const [sidebar, setSidebar] = useState<SwSidebarMode>(() => (window.matchMedia("(max-width: 1100px)").matches ? "drawer" : "side"));
  const [isTouch, setTouch] = useState(false);
  const [isDark, setDark] = useState(false);
  const [webgl, setWebgl] = useState(true);
  const labels = useMemo(() => swViewerLabels(locale), [locale]);

  return (
    <div className="app" style={{ ...(isDark ? dark : null), ...(isTouch ? touch : null) }}>
      <header>
        <h1>SolidWorks Viewer (React)</h1>
        <input type="file" accept=".sldprt,.sldasm,.slddrw" onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} />
        <select aria-label="Language" value={locale} onChange={(e) => setLocale(e.target.value)}>
          {Object.entries(LOCALES).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <label>
          Side bar{" "}
          <select value={sidebar} onChange={(e) => setSidebar(e.target.value as SwSidebarMode)}>
            <option value="side">column</option>
            <option value="drawer">drawer</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={isTouch}
            onChange={(e) => {
              setTouch(e.target.checked);
              if (e.target.checked) setSidebar("drawer");
            }}
          />{" "}
          Touch
        </label>
        <label>
          <input type="checkbox" checked={isDark} onChange={(e) => setDark(e.target.checked)} /> Dark
        </label>
        <label>
          <input
            type="checkbox"
            checked={!webgl}
            onChange={(e) => {
              noWebgl = e.target.checked;
              setWebgl(!e.target.checked);
            }}
          />{" "}
          No WebGL
        </label>
      </header>
      <SwViewerPanel
        // Remount on theme changes, so the cube picks up the new --sw-cube-* colours.
        key={`${isDark} ${isTouch} ${webgl}`}
        className="viewer"
        source={file}
        createWorker={createWorker}
        labels={labels}
        locale={locale}
        sidebar={sidebar}
        sidebarToggle
        views={isTouch ? [] : undefined}
        defaultMeasureMode={isTouch ? null : "auto"}
        background={isDark ? 0x1f2937 : undefined}
        loadingOverlay={file ? <span className="spinner" role="progressbar" aria-label="Loading" /> : null}
        onResult={(r) => {
          window.__swResult = r;
        }}
        onError={(e) => {
          (window.__swErrors ??= []).push(e.message);
        }}
        onAction={(a) => {
          (window.__swActions ??= []).push(a);
        }}
        onReady={(v) => {
          window.__swViewer = v;
        }}
      />
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
