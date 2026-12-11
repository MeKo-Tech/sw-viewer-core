// Component tree helpers, React label merging and panel helpers (pure, no DOM).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  componentParents,
  componentSubtree,
  flattenComponents,
  initialHiddenComponents,
  isComponentHidden,
  isolateComponents,
  PART_PALETTE,
  partColors,
  rgbCss,
  setComponentHidden,
} from "../src/three/components.ts";
import { countComponents, faceTypeCounts, formatDecimal, idSetKey, massGrams, modelSize, parseDecimal, propertyRows, sectionKey, sliderStep } from "../src/react/helpers.ts";
import { defaultMeasurePanelLabels, defaultSheetsLabels, defaultToolbarLabels, mergeLabels, sheetName } from "../src/react/labels.ts";
import type { SwComponentNode } from "../src/types.ts";

const node = (id: string, name: string, extra: Partial<SwComponentNode> = {}): SwComponentNode => ({
  id,
  name,
  kind: "part",
  hidden: false,
  suppressed: false,
  children: [],
  ...extra,
});

const tree: SwComponentNode[] = [
  node("Sub-1", "Sub-1", {
    kind: "assembly",
    children: [node("Sub-1/Cube-1", "Cube-1", { path: "C:\\cad\\Cube.SLDPRT" }), node("Sub-1/Pin-1", "Pin-1")],
  }),
  node("Cube-2", "Cube-2", { path: "D:/other/cube.sldprt" }),
  node("Pin-2", "Pin-2", { hidden: true }),
];

describe("component helpers", () => {
  it("finds parents and sub-trees", () => {
    const parents = componentParents(tree);
    assert.equal(parents.get("Sub-1/Cube-1"), "Sub-1");
    assert.equal(parents.has("Sub-1"), false);
    assert.deepEqual(componentSubtree(tree, "Sub-1"), ["Sub-1", "Sub-1/Cube-1", "Sub-1/Pin-1"]);
    assert.deepEqual(componentSubtree(tree, "unknown"), ["unknown"]);
  });

  it("starts with the components saved hidden and meshes saved invisible", () => {
    const hidden = initialHiddenComponents({ components: tree, meshes: [{ positions: new Float32Array(), indices: new Uint32Array(), componentId: "x", visible: false }] });
    assert.deepEqual(hidden.sort(), ["Pin-2", "x"]);
    assert.deepEqual(initialHiddenComponents(null), []);
  });

  it("hides and shows whole sub-trees; ancestors hide their children", () => {
    const hidden = setComponentHidden(tree, [], "Sub-1", false);
    assert.deepEqual(hidden.sort(), ["Sub-1", "Sub-1/Cube-1", "Sub-1/Pin-1"]);
    const parents = componentParents(tree);
    assert.equal(isComponentHidden("Sub-1/Pin-1", new Set(["Sub-1"]), parents), true);
    assert.equal(isComponentHidden("Cube-2", new Set(["Sub-1"]), parents), false);
    assert.deepEqual(setComponentHidden(tree, hidden, "Sub-1", true), []);
  });

  // A > B > (p1, p2), A > C > p3, A > p4 (suppressed), and D on its own.
  const deep: SwComponentNode[] = [
    node("A", "A", {
      kind: "assembly",
      children: [
        node("B", "B", { kind: "assembly", children: [node("p1", "p1"), node("p2", "p2")] }),
        node("C", "C", { kind: "assembly", children: [node("p3", "p3")] }),
        node("p4", "p4", { suppressed: true }),
      ],
    }),
    node("D", "D"),
  ];
  const parents = componentParents(deep);
  const shown = (hidden: string[]) =>
    flattenComponents(deep)
      .map((n) => n.id)
      .filter((id) => !isComponentHidden(id, new Set(hidden), parents));

  it("shows a component inside a hidden sub-assembly, its siblings stay hidden", () => {
    const all = setComponentHidden(deep, [], "A", false);
    assert.deepEqual(shown(all), ["D"]);
    assert.deepEqual(shown(setComponentHidden(deep, all, "p1", true)), ["A", "B", "p1", "D"]);
    assert.deepEqual(shown(setComponentHidden(deep, all, "B", true)), ["A", "B", "p1", "p2", "D"]);
    // The same when only the ancestor itself is listed as hidden.
    assert.deepEqual(shown(setComponentHidden(deep, ["A"], "p1", true)), ["A", "B", "p1", "D"]);
    // Step by step back to everything.
    const back = ["p1", "p2", "C", "p4"].reduce((h, id) => setComponentHidden(deep, h, id, true), all);
    assert.deepEqual(back, []);
  });

  it("showing leaves visible ancestors and their other children alone", () => {
    // Only B is hidden: C, next to it, stays as it is; so does what was hidden elsewhere.
    assert.deepEqual(shown(setComponentHidden(deep, ["B", "D"], "p2", true)), ["A", "B", "p2", "C", "p3", "p4"]);
    assert.deepEqual(setComponentHidden(deep, ["p2", "p3"], "p2", true), ["p3"]);
  });

  it("shows unknown ids without touching the tree", () => {
    assert.deepEqual(setComponentHidden(deep, ["A", "x"], "x", true), ["A"]);
    assert.deepEqual(setComponentHidden(deep, ["A"], "y", false), ["A", "y"]);
    assert.deepEqual(setComponentHidden(undefined, ["x"], "x", true), []);
  });

  it("isolates components with their sub-trees and ancestors", () => {
    assert.deepEqual(isolateComponents(deep, ["p1"]).sort(), ["C", "D", "p2", "p3"]);
    assert.deepEqual(isolateComponents(deep, ["B"]).sort(), ["C", "D", "p3"]);
    assert.deepEqual(isolateComponents(deep, ["p2", "D"]).sort(), ["C", "p1", "p3"]);
    assert.deepEqual(isolateComponents(deep, ["A", "D"]), []);
    // Showing a neighbour again shows only that.
    assert.deepEqual(shown(setComponentHidden(deep, isolateComponents(deep, ["p1"]), "p3", true)), ["A", "B", "p1", "C", "p3", "p4"]);
  });

  it("isolating only unknown or suppressed components hides nothing", () => {
    assert.deepEqual(isolateComponents(deep, ["p4"]), []);
    assert.deepEqual(isolateComponents(deep, ["x"]), []);
    assert.deepEqual(isolateComponents(deep, []), []);
    assert.deepEqual(isolateComponents(undefined, ["x"]), []);
    assert.deepEqual(isolateComponents(deep, ["x", "p4", "D"]).sort(), ["A", "B", "C", "p1", "p2", "p3"]);
  });

  it("isolating keeps hidden what SolidWorks saved hidden inside, but not the component itself", () => {
    // A > h1 (hidden), B > p1, H (hidden) > (p2, p3), which the decoder then marks hidden too.
    const h = { hidden: true };
    const nodes = [
      node("A", "A", {
        kind: "assembly",
        children: [
          node("h1", "h1", h),
          node("B", "B", { kind: "assembly", children: [node("p1", "p1")] }),
          node("H", "H", { ...h, kind: "assembly", children: [node("p2", "p2", h), node("p3", "p3", h)] }),
        ],
      }),
      node("G", "G", { kind: "assembly", children: [node("h2", "h2", h), node("p4", "p4", { suppressed: true })] }),
    ];
    assert.deepEqual(isolateComponents(nodes, ["A"]).sort(), ["G", "H", "h1", "h2", "p2", "p3"]);
    assert.deepEqual(isolateComponents(nodes, ["h1"]).sort(), ["B", "G", "H", "h2", "p1", "p2", "p3"]);
    assert.deepEqual(isolateComponents(nodes, ["H"]).sort(), ["B", "G", "h1", "h2", "p1"]);
    assert.deepEqual(isolateComponents(nodes, ["p2"]).sort(), ["B", "G", "h1", "h2", "p1", "p3"]);
    assert.deepEqual(isolateComponents(nodes, ["A", "h1"]).sort(), ["G", "H", "h2", "p2", "p3"]);
    // Nothing else is in it.
    assert.deepEqual(isolateComponents(nodes, ["G"]).sort(), ["A", "B", "H", "h1", "p1", "p2", "p3"]);
  });

  it("isolates parts known only from the meshes", () => {
    const meshes = [{ componentId: "p1" }, { componentId: "stem" }, {}];
    assert.deepEqual(isolateComponents(deep, ["D"], meshes).sort(), ["A", "B", "C", "p1", "p2", "p3", "stem"]);
    assert.deepEqual(isolateComponents(deep, ["stem"], meshes).sort(), ["A", "B", "C", "D", "p1", "p2", "p3"]);
    assert.deepEqual(isolateComponents(undefined, ["stem"], [{ componentId: "stem" }, { componentId: "y" }]), ["y"]);
  });

  it("gives instances of the same part file the same colour", () => {
    const colors = partColors(tree, [{ componentId: "Cube" }]);
    // Cube-1 and Cube-2 reference Cube.SLDPRT; Pin-1 and Pin-2 have no path but the same stem.
    assert.deepEqual(colors.get("Sub-1/Cube-1"), colors.get("Cube-2"));
    assert.deepEqual(colors.get("Sub-1/Pin-1"), colors.get("Pin-2"));
    assert.notDeepEqual(colors.get("Sub-1/Cube-1"), colors.get("Sub-1/Pin-1"));
    assert.equal(colors.has("Sub-1"), false);
    assert.ok(colors.has("Cube"));
    assert.equal(rgbCss(PART_PALETTE[0]), "rgb(195 204 216)");
  });
});

describe("React labels and helpers", () => {
  it("merges partial labels, nested records key by key", () => {
    const L = mergeLabels(defaultToolbarLabels, { edges: "Kanten", measureModes: { auto: "Automatisch" } });
    assert.equal(L.edges, "Kanten");
    assert.equal(L.measureModes.auto, "Automatisch");
    assert.equal(L.measureModes.edge, "Edge");
    assert.equal(L.section, "Section");
    assert.equal(mergeLabels(defaultToolbarLabels, undefined), defaultToolbarLabels);
    // Per-kind records merge key by key too; functions are replaced, not merged.
    const M = mergeLabels(defaultMeasurePanelLabels, { items: { radius: "Halbmesser" }, element: (i) => `#${i}` });
    assert.equal(M.items.radius, "Halbmesser");
    assert.equal(M.items.diameter, "Diameter");
    assert.equal(M.element(2), "#2");
    assert.equal(defaultMeasurePanelLabels.items.radius, "Radius");
  });

  it("computes size, mass, face counts and properties", () => {
    assert.deepEqual(modelSize({ bboxMin: [-1, -2, -3], bboxMax: [1, 2, 3] }), [2, 4, 6]);
    assert.equal(massGrams(1_000_000, 7.85), 7850);
    assert.equal(parseDecimal("7,85"), 7.85);
    assert.ok(Number.isNaN(parseDecimal("")));
    assert.deepEqual(faceTypeCounts([{ faces: [{ type: "plane", area: 1, normal: [0, 0, 1], point: [0, 0, 0] }, { type: "other", area: 1 }] }, {}]), { plane: 1, other: 1 });
    assert.deepEqual(countComponents(tree), { parts: 4, assemblies: 1 });
    assert.deepEqual(propertyRows({ b: "2", a: "1", empty: " " }), [["a", "1"], ["b", "2"]]);
    assert.equal(sliderStep(0, 2000), 1);
    assert.equal(sliderStep(1, 1), 0.01);
  });

  it("shows decimals with the locale's separator and parses either", () => {
    assert.equal(formatDecimal(7.85, "de-DE"), "7,85");
    assert.equal(formatDecimal(7.85), "7.85");
    assert.equal(formatDecimal(12345.5, "de-DE"), "12345,5");
    assert.equal(parseDecimal(formatDecimal(2.7, "de-DE")), 2.7);
    assert.equal(parseDecimal(" 2.7 "), 2.7);
  });

  it("names sheets by their saved name or the numbered fallback", () => {
    assert.equal(sheetName(defaultSheetsLabels, "Blatt1", 0), "Blatt1");
    assert.equal(sheetName(defaultSheetsLabels, "", 1), "Sheet 2");
    assert.equal(sheetName(defaultSheetsLabels, "  ", 0), "Sheet 1");
    assert.equal(sheetName({ sheetFallback: (n) => `Blatt ${n}` }, undefined, 2), "Blatt 3");
  });
});

describe("effect keys", () => {
  it("are equal for equal content, whatever the identity", () => {
    assert.equal(idSetKey(["b", "a"]), idSetKey(["a", "b", "a"]));
    assert.notEqual(idSetKey(["a"]), idSetKey(["a", "b"]));
    assert.notEqual(idSetKey([]), idSetKey(undefined));
    assert.equal(idSetKey(undefined), null);
    assert.equal(sectionKey({ axis: "x", offset: 1 }), sectionKey({ axis: "x", offset: 1 }));
    assert.notEqual(sectionKey({ axis: "x", offset: 1 }), sectionKey({ axis: "x", offset: 2 }));
    assert.equal(sectionKey(null), sectionKey(undefined));
  });
});
