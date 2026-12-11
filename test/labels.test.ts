// The ready-made label sets: complete, translated, and free of React and three.js.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { SW_MEASURE_KINDS, SW_SHAPES } from "../src/geometry/index.ts";
import { SW_ISSUE_CODES } from "../src/issues.ts";
import { swLabelsDe, swLabelsEn, swLabelsEs, swViewerLabels } from "../src/labels/index.ts";
import { defaultViewerPanelLabels } from "../src/react/labels.ts";
import { DEFAULT_UNIT_LABELS } from "../src/three/measureModel.ts";
import { defaultViewCubeLabels } from "../src/three/viewCube.ts";
import { defaultMeasureItemLabels, defaultShapeLabels } from "../src/geometry/measure.ts";

const SETS = { de: swLabelsDe, en: swLabelsEn, es: swLabelsEs };

/** Sample arguments per function label; issue texts take all their values at once. */
const SAMPLES: Record<string, unknown[]> = {
  "tree.count": [2, 3],
  error: [new Error("XX")],
};
const ISSUE_PARAMS = { count: 2, missing: 3, total: 9, vertices: 7, budget: 5, message: "XX" };

/** Every text by its path, functions called with sample arguments. */
const flatten = (value: unknown, path = ""): [string, string][] => {
  if (typeof value === "function") {
    const args = path.startsWith("info.issues.") ? [ISSUE_PARAMS] : (SAMPLES[path] ?? ["XX"]);
    return [[path, (value as (...a: unknown[]) => string)(...args)]];
  }
  if (typeof value === "object" && value) return Object.entries(value).flatMap(([k, v]) => flatten(v, path ? `${path}.${k}` : k));
  return [[path, value as string]];
};
const flat = Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, new Map(flatten(v))])) as Record<keyof typeof SETS, Map<string, string>>;

// Texts that are the same in two languages on purpose: units, symbols, shared words.
const SAME = new Set(["X", "Y", "Z", "dX", "dY", "dZ", "mm", "mm²", "cm²", "cm³", "g", "g/cm³", "°"]);
const SAME_DE = new Set([...SAME, "Auto", "Position", "Radius", "Feature", "Features", "Element XX"]);
const SAME_ES = new Set([...SAME, "Auto", "Material"]);

describe("label sets", () => {
  for (const [locale, texts] of Object.entries(flat)) {
    it(`${locale} has a text for everything`, () => {
      assert.deepEqual([...texts.keys()].sort(), [...flat.en.keys()].sort());
      for (const [path, text] of texts) {
        assert.equal(typeof text, "string", path);
        assert.notEqual(text.trim(), "", path);
        assert.doesNotMatch(text, /undefined|NaN|\[object/, path);
      }
      for (const k of SW_MEASURE_KINDS) assert.ok(texts.get(`measure.items.${k}`), k);
      for (const k of SW_SHAPES) assert.ok(texts.get(`measure.shapes.${k}`), k);
      for (const k of SW_ISSUE_CODES) assert.ok(texts.get(`info.issues.${k}`), k);
      assert.ok(texts.get("loading") && texts.get("error"));
    });

    it(`${locale} names every measure kind differently and passes values on`, () => {
      const kinds = SW_MEASURE_KINDS.map((k) => texts.get(`measure.items.${k}`));
      assert.equal(new Set(kinds).size, kinds.length);
      for (const p of ["tree.toggle", "tree.isolate", "tree.expand", "tree.collapse", "measure.remove", "measure.element", "sheets.sheetFallback", "error", "info.issues.assembly-unreadable", "info.issues.analysis-failed"]) {
        assert.match(texts.get(p)!, /XX/, p);
      }
      assert.match(texts.get("info.issues.assembly-geometry-missing")!, /3.*9/);
    });
  }

  it("German and Spanish leave nothing in English", () => {
    const same = (set: Map<string, string>, allowed: Set<string>) =>
      [...set].filter(([path, text]) => text === flat.en.get(path) && !allowed.has(text)).map(([path, text]) => `${path}: ${text}`);
    assert.deepEqual(same(flat.de, SAME_DE), []);
    assert.deepEqual(same(flat.es, SAME_ES), []);
  });

  it("address neither mouse nor touch", () => {
    for (const texts of Object.values(flat)) {
      for (const [path, text] of texts) assert.doesNotMatch(text, /\b(clic|click|tap|toca|tipp|klick|anklick)/i, path);
    }
  });

  it("count with the right plural and group large numbers", () => {
    assert.equal(swLabelsDe.tree.count(1, 0), "1 Teil");
    assert.equal(swLabelsDe.tree.count(2, 1), "2 Teile, 1 Unterbaugruppe");
    assert.equal(swLabelsEs.tree.count(1, 2), "1 pieza, 2 subensamblajes");
    assert.equal(swLabelsEn.tree.count(0, 0), "0 parts");
    assert.match(swLabelsDe.info.issues["assembly-geometry-missing"]({ missing: 12345, total: 20000 }), /^12\.345 von 20\.000 /);
    assert.match(swLabelsDe.info.issues["assembly-tree-transforms"]({ count: 1 }), /1 Komponente ist/);
  });

  it("are chosen by language, English otherwise", () => {
    for (const l of ["de", "de-DE", "DE_at"]) assert.equal(swViewerLabels(l), swLabelsDe);
    for (const l of ["es", "es-MX"]) assert.equal(swViewerLabels(l), swLabelsEs);
    for (const l of ["en-GB", "fr", "est", "den", ""]) assert.equal(swViewerLabels(l), swLabelsEn);
  });

  it("English is the default of the components and matches the geometry's texts", () => {
    assert.equal(defaultViewerPanelLabels, swLabelsEn);
    assert.deepEqual(swLabelsEn.measure.items, defaultMeasureItemLabels);
    assert.deepEqual(swLabelsEn.measure.shapes, defaultShapeLabels);
    assert.deepEqual(swLabelsEn.measure.units, DEFAULT_UNIT_LABELS);
    assert.deepEqual(swLabelsEn.viewCube, defaultViewCubeLabels);
  });

  it("load without React or three.js", () => {
    const url = new URL("../src/labels/index.ts", import.meta.url).href;
    const code = `import { registerHooks } from "node:module";
      registerHooks({ resolve(s, c, next) { if (/^(react|three)/.test(s)) throw new Error("imports " + s); return next(s, c); } });
      await import(${JSON.stringify(url)});`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });
});
