// Toolbar, component tree, info and measure panel and the sheet view: server-rendered
// markup and the pure helpers behind them.

import "./support/tsx.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import { analyzeResult } from "../src/geometry/index.ts";
import { featureRows, foldText, formatDateValue, propertyRows, treeRows, viewerPreview } from "../src/react/helpers.ts";
import { computeMeasurement, type SwViewerPick } from "../src/three/measureModel.ts";
import { swLabelsDe } from "../src/labels/index.ts";
import type { SwComponentNode, SwFeature, SwIssue, SwParseResult } from "../src/types.ts";
import { cube } from "./meshes.ts";

const { SwToolbar } = await import("../src/react/SwToolbar.tsx");
const { SwComponentTree } = await import("../src/react/SwComponentTree.tsx");
const { SwInfoPanel } = await import("../src/react/SwInfoPanel.tsx");
const { SwMeasurePanel } = await import("../src/react/SwMeasurePanel.tsx");
const { SwSheetView } = await import("../src/react/SwSheets.tsx");

const noop = () => {};
/** The tag with this accessible name. */
const tagOf = (s: string, label: string) => new RegExp(`<[a-z]+[^>]*aria-label="${label}"[^>]*>`).exec(s)?.[0] ?? "";

describe("SwToolbar", () => {
  it("shows each new control only with its handler", () => {
    const s = html(h(SwToolbar, {}));
    assert.doesNotMatch(s, /<button/);
    assert.match(html(h(SwToolbar, { onScreenshot: noop })), /aria-label="Save image" title="Save image"/);
  });

  it("marks the display mode", () => {
    const s = html(h(SwToolbar, { displayMode: "xray", onDisplayModeChange: noop }));
    assert.match(tagOf(s, "X-ray"), /aria-pressed="true"/);
    assert.match(tagOf(s, "Shaded"), /aria-pressed="false"/);
    assert.match(s, /role="group" aria-label="Display"/);
  });

  it("disables what needs a selection or something hidden, without removing it", () => {
    const handlers = { onFitSelection: noop, onIsolate: noop, onShowAll: noop };
    const off = html(h(SwToolbar, handlers));
    const on = html(h(SwToolbar, { ...handlers, hasSelection: true, hasHidden: true }));
    for (const label of ["Fit selection", "Isolate", "Show all"]) {
      assert.match(tagOf(off, label), /aria-disabled="true"/, label);
      assert.doesNotMatch(tagOf(on, label), /disabled/, label);
      assert.ok(tagOf(on, label), label);
    }
  });

  it("full screen names what the button does next", () => {
    assert.ok(tagOf(html(h(SwToolbar, { onFullscreenChange: noop })), "Full screen"));
    assert.ok(tagOf(html(h(SwToolbar, { fullscreen: true, onFullscreenChange: noop })), "Exit full screen"));
  });

  it("the section menu is closed by default and can be controlled", () => {
    assert.doesNotMatch(html(h(SwToolbar, { onSectionChange: noop })), /<details[^>]*open/);
    assert.match(html(h(SwToolbar, { onSectionChange: noop, sectionOpen: true })), /<details[^>]*open=""/);
  });
});

const node = (id: string, name = id, children: SwComponentNode[] = [], extra: Partial<SwComponentNode> = {}): SwComponentNode => ({
  id,
  name,
  kind: children.length ? "assembly" : "part",
  hidden: false,
  suppressed: false,
  children,
  ...extra,
});
const tree = [node("a", "Vorrichtung-1", [node("a1", "Öse groß-1"), node("a2", "Gruppe-1", [node("a21", "Schraube M8-1"), node("a22", "Scheibe-1")])]), node("b", "Deckel-1")];
const ids = (rows: { node: SwComponentNode }[]) => rows.map((r) => r.node.id);
const all = () => true;

describe("treeRows", () => {
  it("lists what is open, with level and position", () => {
    const rows = treeRows(tree, (id) => id === "a");
    assert.deepEqual(ids(rows), ["a", "a1", "a2", "b"]);
    assert.deepEqual(rows.map((r) => [r.depth, r.pos, r.size, r.open]), [[0, 1, 2, true], [1, 1, 2, undefined], [1, 2, 2, false], [0, 2, 2, undefined]]);
  });

  it("finds without case and diacritics and shows the ancestors, also of collapsed nodes", () => {
    const rows = treeRows(tree, () => false, "  SCHRAUBE m8 ");
    assert.deepEqual(ids(rows), ["a", "a2", "a21"]);
    assert.deepEqual(rows.map((r) => [r.context, r.pos, r.size]), [[true, 1, 1], [true, 1, 1], [false, 1, 1]]);
    assert.deepEqual(ids(treeRows(tree, all, "ose GROSS")), ["a", "a1"]);
    assert.deepEqual(ids(treeRows(tree, all, "gruppe")), ["a", "a2"]);
    assert.deepEqual(treeRows(tree, all, "zzz"), []);
    assert.equal(foldText("Größe É"), "grosse e");
  });
});

describe("SwComponentTree", () => {
  const props = { components: tree, hidden: [] as string[], onHiddenChange: noop };
  const row = (s: string, id: string) => new RegExp(`<div[^>]*data-id="${id}"[^>]*>`).exec(s)?.[0] ?? "";

  it("without the new handlers: no search, no selection, no isolate; the name belongs to the checkbox", () => {
    const s = html(h(SwComponentTree, props));
    assert.doesNotMatch(s, /type="search"|aria-selected|sw-tree-isolate/);
    assert.match(s, /<label class="sw-tree-row">/);
    assert.match(s, /role="tree"/);
  });

  it("marks the selected row, which is the one in the tab order", () => {
    const s = html(h(SwComponentTree, { ...props, selected: "a21", onSelect: noop }));
    assert.match(row(s, "a21"), /aria-level="3".*aria-selected="true"/);
    assert.match(row(s, "a21"), /tabindex="0"/);
    assert.match(row(s, "b"), /tabindex="-1".*aria-selected="false"/);
    assert.equal(s.split('tabindex="0"').length - 1, 1);
  });

  it("opens the sub-assemblies around the selection in a collapsed tree", () => {
    const closed = html(h(SwComponentTree, { ...props, collapseAbove: 0 }));
    assert.equal(row(closed, "a21"), "");
    const s = html(h(SwComponentTree, { ...props, collapseAbove: 0, selected: "a21", onSelect: noop }));
    assert.ok(row(s, "a21") && row(s, "a22"));
    assert.match(row(s, "a2"), /aria-expanded="true"/);
  });

  it("searches, and says when nothing matches", () => {
    const s = html(h(SwComponentTree, { ...props, search: "scheibe", onSearchChange: noop, labels: swLabelsDe.tree }));
    assert.match(s, /type="search"[^>]*placeholder="Komponenten suchen"|placeholder="[^"]+"[^>]*type="search"/);
    assert.ok(row(s, "a22") && row(s, "a2") && !row(s, "a21") && !row(s, "b"));
    assert.match(row(s, "a2"), /sw-tree-context/);
    assert.match(html(h(SwComponentTree, { ...props, search: "zzz", onSearchChange: noop })), /No matches/);
    // Without a handler there is no field, so nothing is filtered.
    assert.ok(row(html(h(SwComponentTree, { ...props, search: "zzz" })), "b"));
  });

  it("offers isolating, but not for suppressed components", () => {
    const components = [node("p", "P-1"), node("q", "Q-1", [], { suppressed: true })];
    const s = html(h(SwComponentTree, { ...props, components, onIsolate: noop, onSelect: noop }));
    assert.match(s, /aria-label="Show only P-1"/);
    assert.doesNotMatch(s, /Show only Q-1/);
    assert.match(row(s, "q"), /aria-disabled="true"/);
  });
});

const part = (extra: Partial<SwParseResult> = {}): SwParseResult => {
  const r: SwParseResult = { kind: "part", meshes: [cube(10)], warnings: [], ...extra };
  analyzeResult(r);
  return r;
};
const massProps = { volume: 1000, area: 600, centerOfMass: [1, -2.5, 0] as [number, number, number], mass: 2.7 };
const feature = (id: number, name: string, children: number[] = [], dimensions: SwFeature["dimensions"] = []): SwFeature => ({ id, name, kind: "other", children, dimensions });

describe("SwInfoPanel", () => {
  const rowsOf = (s: string) => new Map([...s.matchAll(/<dt>(?:<label[^>]*>)?([^<]*)(?:<\/label>)?<\/dt><dd>(.*?)<\/dd>/g)].map((m) => [m[1], m[2]]));

  it("computes volume and mass without saved values, as approximate", () => {
    const s = html(h(SwInfoPanel, { result: part() }));
    const rows = rowsOf(s);
    assert.equal(rows.get("Volume ≈"), "1.00 cm³");
    assert.equal(rows.get("Mass ≈"), "7.9 g");
    assert.match(s, /Values with ≈/);
    assert.doesNotMatch(s, /saved by SolidWorks/);
  });

  it("shows the saved values as exact, with material, configuration and centre of mass", () => {
    const s = html(
      h(SwInfoPanel, {
        result: part({
          massProps,
          material: { name: "EN AW-6060", density: 2.7 },
          configurations: [
            { id: 0, name: "Lang", active: false, material: "Stahl" },
            { id: 1, name: "Kurz", active: true },
          ],
        }),
      }),
    );
    const rows = rowsOf(s);
    assert.equal(rows.get("Volume"), "1.00 cm³");
    assert.equal(rows.get("Surface area"), "6.00 cm²");
    assert.equal(rows.get("Mass"), "2.7 g");
    assert.equal(rows.get("Centre of mass"), "1.00 / -2.50 / 0.00 mm");
    assert.equal(rows.get("Material"), "EN AW-6060");
    assert.equal(rows.get("Configuration"), "Kurz");
    assert.match(s, /value="2.7"/);
    assert.match(s, /saved by SolidWorks/);
    assert.doesNotMatch(s, /≈ come/);
    assert.match(s, /Configuration<!-- --> \(|Configuration \(2\)/);
    assert.match(s, /<li[^>]*aria-current="true"><span>Kurz/);
  });

  it("takes the density from the app, the material, the saved mass, then the default", () => {
    const value = (result: SwParseResult, props = {}) => /value="([^"]*)"/.exec(html(h(SwInfoPanel, { result, ...props })))?.[1];
    assert.equal(value(part({ massProps, material: { name: "x", density: 1.5 } }), { density: 8 }), "8");
    assert.equal(value(part({ massProps, material: { name: "x", density: 1.5 } }), { defaultDensity: 8 }), "1.5");
    assert.equal(value(part({ massProps, material: { name: "x" } }), { defaultDensity: 8 }), "2.7");
    assert.equal(value(part(), { defaultDensity: 8 }), "8");
    // A density chosen by the app gives another mass than the saved one.
    const rows = rowsOf(html(h(SwInfoPanel, { result: part({ massProps }), density: 8 })));
    assert.equal(rows.get("Mass ≈"), "8.0 g");
    // It has the saved volume, so nothing comes from the display mesh.
    const s = html(h(SwInfoPanel, { result: part({ massProps }), density: 8 }));
    assert.match(s, /mass with ≈ is calculated/);
    assert.doesNotMatch(s, /display mesh/);
    // Saved values without a material have no mass.
    assert.equal(rowsOf(html(h(SwInfoPanel, { result: part({ massProps: { ...massProps, mass: undefined } }) }))).get("Mass ≈"), "7.9 g");
  });

  it("shows issues first, warnings before infos, and skips unknown codes", () => {
    const issues = [
      { code: "analysis-skipped", severity: "info", params: { vertices: 1, budget: 1 } },
      { code: "from-the-future", severity: "warning" },
      { code: "stale-mesh", severity: "warning" },
      { code: "stale-mesh", severity: "warning" },
    ] as SwIssue[];
    const s = html(h(SwInfoPanel, { result: part({ issues }), labels: swLabelsDe.info }));
    const found = [...s.matchAll(/data-severity="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(found, ["warning", "info"]);
    assert.ok(s.indexOf("sw-issues") < s.indexOf("<dl"));
    assert.ok(s.includes(swLabelsDe.info.issues["stale-mesh"]({})));
    assert.doesNotMatch(html(h(SwInfoPanel, { result: part({ issues: [] }) })), /sw-issues/);
  });

  it("lists features with their dimensions, sketches under them, and caps long lists", () => {
    const s = html(h(SwInfoPanel, { result: part({ features: [feature(2, "Skizze1", [], [{ name: "D1", text: "Ø3.3" }]), feature(1, "Bohrung1", [2])] }) }));
    assert.match(s, /Features<!-- --> \(|Features \(2\)/);
    assert.ok(s.indexOf("Bohrung1") < s.indexOf("Skizze1"));
    assert.match(s, /padding-inline-start:min\(14px, 50%\)"><span>Skizze1<\/span><span class="sw-feature-dim" title="D1">Ø3.3</);
    const many = html(h(SwInfoPanel, { result: part({ features: Array.from({ length: 320 }, (_, i) => feature(i, `F${i}`)) }) }));
    assert.equal(many.split("sw-list-item").length - 1, 300);
    assert.match(many, />Show 20 more</);
    const configurations = Array.from({ length: 310 }, (_, i) => ({ id: i, name: `C${i}`, active: i === 0 }));
    const configs = html(h(SwInfoPanel, { result: part({ configurations }) }));
    assert.equal(configs.split("sw-list-item").length - 1, 300);
    assert.match(configs, />Show 10 more</);
    const properties = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`P${i}`, "x"]));
    assert.match(html(h(SwInfoPanel, { result: part({ properties }) })), />Show 1 more</);
    assert.doesNotMatch(html(h(SwInfoPanel, { result: part({ features: [] }) })), /Features/);
  });

  it("hides technical properties", () => {
    const s = html(h(SwInfoPanel, { result: part({ properties: { "SW-Folder Name": "C:\\secret", SW_UnitsForce: "3", "Part Number": "4711" } }) }));
    assert.doesNotMatch(s, /secret|SW_Units/);
    assert.match(s, /4711/);
    const weight = { result: part({ properties: { Weight: "0.26" } }) };
    assert.doesNotMatch(html(h(SwInfoPanel, weight)), /Weight/);
    assert.match(html(h(SwInfoPanel, { ...weight, showMass: false })), /Weight/);
    assert.doesNotMatch(html(h(SwInfoPanel, { result: part({ properties: { SW_UnitsForce: "3" } }) })), /Properties/);
  });
});

describe("panel helpers", () => {
  it("featureRows survives cycles and unknown children", () => {
    const rows = featureRows([feature(1, "a", [2, 99]), feature(2, "b", [1]), feature(3, "c")]);
    assert.deepEqual(rows.map((r) => [r.feature.id, r.depth]), [[3, 0], [1, 0], [2, 1]]);
    assert.deepEqual(featureRows(undefined), []);
  });

  it("featureRows takes a chain of any length, and stops indenting it", () => {
    const n = 10_000;
    const chain = Array.from({ length: n }, (_, i) => feature(i, `F${i}`, [(i + 1) % n]));
    for (const features of [chain, [...chain.slice(0, -1), feature(n - 1, "last")]]) {
      const rows = featureRows(features);
      assert.deepEqual(rows.map((r) => r.feature.id), chain.map((f) => f.id));
      assert.equal(rows[63].depth, 63);
      assert.equal(Math.max(...rows.map((r) => r.depth)), 64);
    }
    assert.match(html(h(SwInfoPanel, { result: part({ features: chain }) })), />Show 300 more</);
  });

  it("featureRows keeps the order of nested features", () => {
    const rows = featureRows([feature(4, "d"), feature(1, "a", [2, 4]), feature(2, "b", [3]), feature(3, "c")]);
    assert.deepEqual(rows.map((r) => [r.feature.id, r.depth]), [[1, 0], [2, 1], [3, 2], [4, 1]]);
  });

  it("propertyRows leaves out placeholders, and a mass without a unit when one is shown", () => {
    for (const value of ["Material <nicht festgelegt>", "Material <not specified>", "Material <sin especificar>", "<not specified>"]) {
      assert.deepEqual(propertyRows({ Material: value, Werkstoff: value }), [], value);
    }
    assert.deepEqual(propertyRows({ Norm: "M6 <A2>" }), [["Norm", "M6 <A2>"]]);
    const props = { Weight: "3135.91", Gewicht: "3,1 kg" };
    assert.deepEqual(propertyRows(props), [["Gewicht", "3,1 kg"], ["Weight", "3135.91"]]);
    assert.deepEqual(propertyRows(props, undefined, true), [["Gewicht", "3,1 kg"]]);
  });

  it("propertyRows keeps author, dates and numbers, once each", () => {
    const rows = propertyRows({
      creator: "Muster",
      created: "2016-09-27",
      "SW-Author": "Muster",
      "SW-Last Saved By": "Beispiel",
      "SW-Created Date": "Dienstag, 27. September 2016",
      "SW-Datum der letzten Speicherung": "gestern",
      "SW-Part Number": "4711",
      "SW-MassProp-Config-0": "0, 0",
      "SW-Config-Model-View-Sheet-List": "C:\\x",
      "SW-Dateititel": "x",
      SW_UnitSystem: "4",
      IsTrayShow: "3",
      V_WorldOrientation: "1",
      Werkstoff: "1.4301",
    });
    assert.deepEqual(rows, [
      ["created", "Sep 27, 2016"],
      ["creator", "Muster"],
      ["Datum der letzten Speicherung", "gestern"],
      ["Last Saved By", "Beispiel"],
      ["Part Number", "4711"],
      ["Werkstoff", "1.4301"],
    ]);
  });

  it("formatDateValue formats ISO dates only", () => {
    assert.equal(formatDateValue("2016-09-27", "de-DE"), "27.09.2016");
    assert.match(formatDateValue("2016-09-27T10:00:22Z", "de-DE"), /^2[78]\.09\.2016, \d\d:\d\d$/);
    for (const x of ["2016-99-27", "2016", "4711-01", "1:20", "2016-09-27 oder so"]) assert.equal(formatDateValue(x, "de-DE"), x);
  });
});

describe("SwMeasurePanel", () => {
  it("names the feature of a picked face when it is known", () => {
    const mesh = part().meshes[0];
    const pick = { kind: "face", mesh, face: 0, featureId: 7 } as SwViewerPick;
    const measurement = computeMeasurement([pick]);
    const s = html(h(SwMeasurePanel, { measurement, features: [feature(7, "Würfel1")], labels: { feature: "Merkmal" } }));
    assert.match(s, /<th scope="row">Merkmal<\/th><td>Würfel1<\/td>/);
    assert.doesNotMatch(html(h(SwMeasurePanel, { measurement, features: [feature(8, "X")] })), />Feature</);
    assert.doesNotMatch(html(h(SwMeasurePanel, { measurement })), />Feature</);
  });
});

describe("SwSheetView", () => {
  it("shows the sheet with zoom buttons, fitted at first", () => {
    const s = html(h(SwSheetView, { sheets: [{ name: "", image: new Uint8Array() }], urls: ["blob:x"], index: 0, labels: swLabelsDe.sheets }));
    assert.match(s, /class="sw-sheet-canvas" tabindex="0" role="group" aria-label="Blatt 1"/i);
    assert.match(s, /<img src="blob:x" alt="Blatt 1" draggable="false"/);
    assert.match(tagOf(s, swLabelsDe.sheets.zoomOut), /aria-disabled="true"/);
    assert.match(tagOf(s, swLabelsDe.sheets.zoomReset), /aria-disabled="true"/);
    assert.doesNotMatch(tagOf(s, swLabelsDe.sheets.zoomIn), /disabled/);
  });

  it("says when the browser cannot show the image", () => {
    const el = SwSheetView({ sheets: [], urls: ["blob:x"], index: 0, onError: noop });
    assert.equal(el?.props.onError, noop);
  });

  it("renders nothing without a URL", () => {
    assert.equal(html(h(SwSheetView, { sheets: [], urls: [], index: 0 })), "");
  });
});

describe("viewerPreview", () => {
  const bytes = new Uint8Array([1]);
  const empty = { kind: "part", meshes: [], warnings: [], preview: bytes } as SwParseResult;
  const withMesh = { ...empty, meshes: [{ positions: new Float32Array(9), indices: new Uint32Array(3) }] } as SwParseResult;

  it("is the thumbnail of a file without a model", () => {
    assert.deepEqual(viewerPreview(empty, false), { bytes, type: "image/png" });
    assert.deepEqual(viewerPreview({ ...empty, previewType: "image/bmp" }, false), { bytes, type: "image/bmp" });
    assert.equal(viewerPreview(withMesh, false), null);
    assert.equal(viewerPreview({ ...empty, preview: undefined }, false), null);
    assert.equal(viewerPreview(null, false), null);
  });

  it("stands in for a model that cannot be drawn", () => {
    assert.deepEqual(viewerPreview(withMesh, true), { bytes, type: "image/png" });
    assert.equal(viewerPreview({ ...withMesh, preview: undefined }, true), null);
  });

  it("stands in for a file that failed to parse", () => {
    const image = { bytes, type: "image/bmp" as const };
    assert.equal(viewerPreview(null, false, image), image);
    assert.equal(viewerPreview(null, true, image), image);
  });
});
