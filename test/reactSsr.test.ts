// Server-rendered markup of the React components (react-dom/server, no DOM, no WebGL):
// panel layout and sidebar modes, 3D tools hidden over sheets, overlays, locale and
// unit labels, the path tooltip opt-in, and the useSwViewerState hook.

import "./support/tsx.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { analyzeResult } from "../src/geometry/index.ts";
import type { SwViewerAction } from "../src/react/actions.ts";
import type { SwComponentNode, SwParseResult } from "../src/types.ts";
import { cube } from "./meshes.ts";

const { SwViewer } = await import("../src/react/SwViewer.tsx");
const { SwViewerPanel } = await import("../src/react/SwViewerPanel.tsx");
const { SwToolbar } = await import("../src/react/SwToolbar.tsx");
const { SwComponentTree } = await import("../src/react/SwComponentTree.tsx");
const { SwInfoPanel } = await import("../src/react/SwInfoPanel.tsx");
const { fallbackPreview, largeSheet, useSwViewerState } = await import("../src/react/useSwViewerState.ts");

const part = (): SwParseResult => {
  const r: SwParseResult = { kind: "part", meshes: [cube(10)], warnings: [] };
  analyzeResult(r);
  return r;
};
const drawing: SwParseResult = {
  kind: "drawing",
  meshes: [],
  warnings: [],
  sheets: [
    { name: "", image: new Uint8Array([1]) },
    { name: "Detail", image: new Uint8Array([2]) },
  ],
};
const node = (id: string, path?: string): SwComponentNode => ({ id, name: id, path, kind: "part", hidden: false, suppressed: false, children: [] });

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("SwViewer markup", () => {
  it("keeps the app's position and sets none itself", () => {
    assert.match(html(h(SwViewer, { style: { position: "absolute", inset: 0 } })), /^<div style="position:absolute;inset:0">/);
    assert.match(html(h(SwViewer, { className: "absolute inset-0" })), /^<div class="absolute inset-0">/);
  });
});

describe("SwViewerPanel markup", () => {
  it("side bar as a column by default, without a toggle", () => {
    const s = html(h(SwViewerPanel, { result: part() }));
    assert.match(s, /class="sw-panel-body" data-side=""/);
    assert.match(s, /<aside[^>]*class="sw-panel-side"/);
    assert.doesNotMatch(s, /sw-sidebar-toggle/);
    assert.match(s, /aria-label="Measure"/);
  });

  it("drawer mode: closed, with a toggle that controls it", () => {
    const s = html(h(SwViewerPanel, { result: part(), sidebar: "drawer", labels: { sidebarShow: "Details zeigen" } }));
    const id = /<aside id="([^"]+)"/.exec(s)?.[1];
    assert.ok(id);
    assert.match(s, new RegExp(`aria-expanded="false" aria-controls="${id}" aria-label="Details zeigen"`));
    assert.match(s, /data-drawer="" hidden=""/);
    assert.doesNotMatch(s, /data-side=""/);
  });

  it("an open drawer and a closed column follow the props", () => {
    assert.doesNotMatch(html(h(SwViewerPanel, { result: part(), sidebar: "drawer", sidebarOpen: true })), /hidden=""/);
    const closed = html(h(SwViewerPanel, { result: part(), sidebar: "side", defaultSidebarOpen: false, sidebarToggle: true }));
    assert.match(closed, /hidden=""/);
    assert.match(closed, /sw-sidebar-toggle/);
    assert.doesNotMatch(html(h(SwViewerPanel, { result: part(), sidebar: false })), /<aside/);
  });

  it("hides the 3D tools while a sheet is shown, keeps toolbar extras", () => {
    const s = html(h(SwViewerPanel, { result: drawing, toolbarExtra: h("button", { id: "extra" }, "X") }));
    assert.doesNotMatch(s, /aria-label="Measure"/);
    assert.doesNotMatch(s, />Edges</);
    assert.doesNotMatch(s, />Section</);
    assert.match(s, /id="extra"/);
    // The first sheet is selected; its unnamed button uses the fallback name.
    assert.match(s, /aria-pressed="true"[^>]*><span class="sw-sheet-name">Sheet 1</);
    assert.match(s, />Detail</);
  });

  it("switches between the sheets and the model of a drawing in the toolbar", () => {
    const toggle = /aria-pressed="false">3D model<\/button><button type="button" class="sw-btn" aria-pressed="true">Sheets</;
    assert.match(html(h(SwViewerPanel, { result: { ...drawing, meshes: part().meshes }, sidebar: false })), toggle);
    assert.doesNotMatch(html(h(SwViewerPanel, { result: drawing, sidebar: false })), /3D model/);
  });

  it("offers only the given views", () => {
    const s = html(h(SwViewerPanel, { result: part(), views: [] }));
    assert.match(s, /aria-label="Fit"/);
    assert.doesNotMatch(s, />Front</);
  });

  it("shows the loading overlay until the model is on screen, and children always", () => {
    const loading = h("span", { className: "spin" });
    const kid = h("i", { className: "kid" });
    assert.match(html(h(SwViewerPanel, { result: null, loadingOverlay: loading, children: kid })), /<div class="sw-panel-loading"><span class="spin"><\/span><\/div><i class="kid">/);
    // Waiting for the first frame of a mesh.
    assert.match(html(h(SwViewerPanel, { result: part(), loadingOverlay: loading })), /sw-panel-loading/);
    // Nothing to draw: sheets only.
    assert.doesNotMatch(html(h(SwViewerPanel, { result: drawing, loadingOverlay: loading, children: kid })), /sw-panel-loading/);
  });
});

describe("SwViewerPanel 0.4 controls", () => {
  const assembly = (): SwParseResult => ({ ...part(), kind: "assembly", components: [node("A-1"), { ...node("B-1"), hidden: true }, { ...node("C-1"), suppressed: true }] });

  it("a part: display modes, screenshot and full screen, nothing for components", () => {
    const s = html(h(SwViewerPanel, { result: part() }));
    for (const label of ["X-ray", "Wireframe", "Save image", "Full screen"]) assert.match(s, new RegExp(`aria-label="${label}"`), label);
    for (const label of ["Isolate", "Show all", "Fit selection"]) assert.doesNotMatch(s, new RegExp(`aria-label="${label}"`), label);
    assert.doesNotMatch(s, /data-fullscreen/);
  });

  it("an assembly: search, selectable rows, isolate and show all", () => {
    const s = html(h(SwViewerPanel, { result: assembly() }));
    assert.match(s, /class="sw-input sw-tree-search"/);
    assert.match(s, /aria-selected="false"/);
    assert.match(s, /aria-label="Show only A-1"/);
    assert.doesNotMatch(s, /aria-label="Show only C-1"/);
    assert.match(s, /aria-label="Isolate" title="Isolate" aria-disabled="true"/);
    // Something is saved as hidden.
    assert.match(s, /aria-label="Show all" title="Show all">/);
  });

  it("the full screen button can be left out; over a sheet there is no screenshot", () => {
    assert.doesNotMatch(html(h(SwViewerPanel, { result: part(), fullscreenButton: false })), /Full screen/);
    const s = html(h(SwViewerPanel, { result: drawing }));
    assert.doesNotMatch(s, /Save image|X-ray/);
    assert.match(s, /Full screen/);
  });

  it("the display modes and the screenshot can be left out", () => {
    const s = html(h(SwViewerPanel, { result: part(), displayModeButtons: false, screenshotButton: false }));
    assert.doesNotMatch(s, /Save image|X-ray|aria-label="Display"/);
    assert.match(s, />Edges</);
    assert.match(s, /Full screen/);
  });

  it("takes the focus of presses next to its controls", () => {
    assert.match(html(h(SwViewerPanel, { result: part() })), /^<div class="sw-panel" tabindex="-1"/);
  });

  it("a file with a thumbnail only says so, one with nothing shows the app's fallback", () => {
    const none: SwParseResult = { kind: "part", meshes: [], warnings: [] };
    assert.match(html(h(SwViewerPanel, { result: { ...none, preview: new Uint8Array([1]) } })), /role="status">Only the preview image is available\.</);
    assert.match(html(h(SwViewerPanel, { result: none })), /role="status">The file contains no displayable geometry\.</);
    const s = html(h(SwViewerPanel, { result: none, fallback: h("b", null, "Download") }));
    assert.match(s, /<b>Download<\/b>/);
    assert.doesNotMatch(s, /sw-status/);
  });
});

describe("labels and locale in markup", () => {
  it("toolbar slider values use the locale and the unit labels", () => {
    const s = html(
      h(SwToolbar, {
        section: { kind: "axis", axis: "x", offset: 1.5 },
        box: { min: [0, 0, 0], max: [10, 10, 10] },
        onSectionChange: () => {},
        locale: "de-DE",
        labels: { units: { length: "Millimeter" } },
      }),
    );
    assert.match(s, /<output>1,5 Millimeter<\/output>/);
  });

  it("the info panel shows the density with the locale separator and labelled units", () => {
    const s = html(h(SwInfoPanel, { result: part(), locale: "de-DE", labels: { units: { mass: "Gramm", density: "g/ccm" } } }));
    assert.match(s, /value="7,85"/);
    assert.match(s, /g\/ccm/);
    assert.match(s, /7,9 Gramm/);
    assert.match(s, /10,00 × 10,00 × 10,00 mm/);
  });

  it("the tree shows file paths only on request", () => {
    const components = [node("A-1", "C:\\Users\\someone\\OneDrive\\a.sldprt")];
    const props = { components, hidden: [], onHiddenChange: () => {} };
    assert.doesNotMatch(html(h(SwComponentTree, props)), /title=/);
    assert.match(html(h(SwComponentTree, { ...props, showPaths: true })), /title="C:\\Users/);
  });
});

const probe = (result: SwParseResult | null, opts?: Parameters<typeof useSwViewerState>[1]) => {
  let state: ReturnType<typeof useSwViewerState> | undefined;
  const Probe = () => {
    state = useSwViewerState(result, opts);
    return null;
  };
  html(h(Probe));
  return state!;
};

describe("useSwViewerState", () => {
  it("a part: 3D tools on, waiting for the first frame", () => {
    const s = probe(part());
    assert.equal(s.modelTools, true);
    assert.equal(s.ready, false);
    assert.equal(s.measureMode, "auto");
    assert.equal(s.sheet, null);
    assert.ok(s.toolbarProps.onMeasureModeChange && s.toolbarProps.onSectionChange && s.toolbarProps.onPickSection);
    assert.ok(s.measureProps);
    assert.equal(s.sheetsProps, null);
    assert.equal(s.treeProps, null);
    assert.deepEqual(s.box, { min: [-5, -5, -5], max: [5, 5, 5] });
  });

  it("a drawing without a model opens on its first sheet and is ready at once", () => {
    const s = probe(drawing, { defaultMeasureMode: null });
    assert.equal(s.sheet, 0);
    assert.equal(s.modelTools, false);
    assert.equal(s.ready, true);
    assert.equal(s.measureMode, null);
    assert.equal(s.toolbarProps.onEdgesChange, undefined);
    assert.equal(s.sheetsProps?.selected, 0);
    assert.equal(s.sheetViewProps?.index, 0);
    assert.equal(s.measureProps, null);
  });

  it("a drawing with a model opens on its sheet too, without waiting for the model", () => {
    const s = probe({ ...drawing, meshes: part().meshes });
    assert.equal(s.sheet, 0);
    assert.equal(s.hasModel, true);
    assert.equal(s.modelTools, false);
    assert.equal(s.ready, true);
  });

  it("an assembly gets tree props with the saved hidden components", () => {
    const r = part();
    r.kind = "assembly";
    r.components = [node("A-1"), { ...node("B-1"), hidden: true }];
    const s = probe(r);
    assert.deepEqual(s.hidden, ["B-1"]);
    assert.deepEqual(s.treeProps?.hidden, ["B-1"]);
    assert.ok(s.toolbarProps.onColorModeChange);
    assert.equal(count(JSON.stringify(s.viewerProps.hiddenComponents), "B-1"), 1);
  });

  it("learns of a failed viewer also where the app replaces onError", () => {
    const { viewerProps } = probe(part());
    assert.equal(typeof viewerProps.onFailed, "function");
    assert.notEqual(viewerProps.onFailed, viewerProps.onError);
  });

  it("nothing loaded: not ready, no panels", () => {
    const s = probe(null);
    assert.equal(s.ready, false);
    assert.equal(s.hasModel, false);
    assert.equal(s.viewerProps.result, null);
  });

  const assembly = (): SwParseResult => ({ ...part(), kind: "assembly", components: [node("A-1"), node("B-1")] });

  it("component tools need components", () => {
    const tools = (r: SwParseResult) => {
      const { onIsolate, onShowAll, onFitSelection } = probe(r).toolbarProps;
      return [onIsolate, onShowAll, onFitSelection].map((x) => !!x);
    };
    assert.deepEqual(tools(part()), [false, false, false]);
    assert.deepEqual(tools(assembly()), [true, true, true]);
    // A drawing without a tree: cached parts under ids of their own.
    const [mesh] = part().meshes;
    assert.deepEqual(tools({ ...drawing, sheets: undefined, meshes: [{ ...mesh, componentId: "a" }] }), [false, false, false]);
    assert.deepEqual(tools({ ...drawing, sheets: undefined, meshes: ["a", "b"].map((componentId) => ({ ...mesh, componentId })) }), [true, true, true]);
  });

  it("starts unselected, shaded, without a search and with the section menu closed", () => {
    const s = probe(assembly());
    assert.equal(s.selectedComponent, null);
    assert.equal(s.viewerProps.selectedComponent, null);
    assert.equal(s.displayMode, "shaded");
    assert.equal(s.treeProps?.search, "");
    assert.equal(s.toolbarProps.sectionOpen, false);
    assert.equal(s.toolbarProps.hasSelection, false);
    assert.equal(s.failed, false);
  });

  it("without a viewer: no shortcuts, and a screenshot is refused", async () => {
    const s = probe(assembly());
    assert.equal(s.runShortcut({ type: "edges" }), false);
    await assert.rejects(s.screenshot(), /no viewer/);
  });

  it("reports what the user does, without names or ids", () => {
    const actions: SwViewerAction[] = [];
    const s = probe(assembly(), { onAction: (a) => actions.push(a) });
    s.toolbarProps.onEdgesChange?.(false);
    s.toolbarProps.onDisplayModeChange?.("xray");
    s.toolbarProps.onDisplayModeChange?.("shaded"); // Already on.
    s.toolbarProps.onMeasureModeChange?.(null);
    s.toolbarProps.onSectionChange?.({ kind: "axis", axis: "x", offset: 1 });
    s.toolbarProps.onSectionChange?.(null); // Already off.
    s.treeProps?.onSelect?.("A-1");
    s.viewerProps.onComponentPick("B-1");
    s.viewerProps.onComponentPick(null); // Nothing was selected.
    s.treeProps?.onHiddenChange(["A-1"]);
    s.treeProps?.onIsolate?.("A-1");
    s.treeProps?.onIsolate?.("unknown");
    s.treeProps?.onSearchChange?.("A-");
    s.setEdges(true); // The app's own change.
    assert.deepEqual(
      actions.map((a) => [a.type, a.value, a.via].filter(Boolean).join(" ")),
      [
        "edges off toolbar",
        "display-mode xray toolbar",
        "measure-mode off toolbar",
        "section axis toolbar",
        "component-select select tree",
        "component-select select model",
        "component-visibility hide tree",
        "component-visibility isolate tree",
        "tree-search tree",
      ],
    );
    assert.doesNotMatch(JSON.stringify(actions), /A-1|B-1/);
  });

  it("hands the part's features to the measure panel", () => {
    const features = [{ id: 1, name: "Cut1", kind: "cut" as const, children: [], dimensions: [] }];
    assert.equal(probe({ ...part(), features }).measureProps?.features, features);
  });
});

describe("pictures instead of the model", () => {
  it("the thumbnail, when there is neither a model that can be shown nor a sheet", () => {
    const preview = new Uint8Array([1]);
    assert.equal(fallbackPreview({ ...part(), preview }, false), null);
    assert.deepEqual(fallbackPreview({ ...part(), preview }, true), { bytes: preview, type: "image/png" });
    assert.deepEqual(fallbackPreview({ ...part(), meshes: [], preview, previewType: "image/bmp" }, false), { bytes: preview, type: "image/bmp" });
    assert.equal(fallbackPreview({ ...drawing, preview }, true), null);
    assert.equal(fallbackPreview(part(), true), null);
    assert.equal(fallbackPreview(null, true), null);
  });

  it("the large preview of a single sheet, when it is larger than the sheet image", () => {
    const bmp = (width: number, height: number) => {
      const b = new Uint8Array(54);
      b.set([0x42, 0x4d]);
      new DataView(b.buffer).setInt32(18, width, true);
      new DataView(b.buffer).setInt32(22, height, true);
      return b;
    };
    const png = (width: number, height: number) => {
      const b = new Uint8Array(33);
      b.set([0x89, 0x50, 0x4e, 0x47]);
      new DataView(b.buffer).setUint32(16, width);
      new DataView(b.buffer).setUint32(20, height);
      return b;
    };
    const sheet = { name: "1", image: png(640, 480) };
    const previewLarge = { bytes: bmp(2000, -1000), type: "image/bmp" };
    assert.equal(largeSheet({ ...drawing, sheets: [sheet], previewLarge }), previewLarge);
    assert.equal(largeSheet({ ...drawing, sheets: [{ ...sheet, image: png(3000, 2000) }], previewLarge }), null);
    assert.equal(largeSheet({ ...drawing, sheets: [sheet, sheet], previewLarge }), null);
    assert.equal(largeSheet({ ...drawing, sheets: [sheet] }), null);
    // Only the large preview has something to fall back to.
    assert.equal(typeof probe({ ...drawing, sheets: [sheet], previewLarge }).sheetViewProps?.onError, "function");
    assert.equal(probe({ ...drawing, sheets: [sheet] }).sheetViewProps?.onError, undefined);
  });
});
