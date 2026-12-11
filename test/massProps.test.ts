// Saved mass properties, the material tree and the stamps that tell a stale mesh.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SwContainer } from "../src/container.ts";
import { massPropsOf, parseMassProps } from "../src/massProps.ts";
import { materialOf, parseMaterialTree } from "../src/material.ts";
import { parseSwFile } from "../src/parse.ts";
import { isMeshStale } from "../src/stamps.ts";
import { decoderPartNames, readDecoderPart, readDecoderTruth, readFixture, skipUnless, skipWithoutDecoder } from "./fixtures.ts";
import { u32 } from "./swFile.ts";

/** A 20 × 10 × 5 mm block of steel. */
const value = ({ com = [0.01, 0.005, 0.0025], volume = 1e-6, area = 7e-4, mass = 0.00785 } = {}) =>
  [...com, volume, area, mass, 1, 2, 3, 0, 0, 0, 1, 0].map((x) => x.toFixed(16)).join(", ");
const STATS = { bboxMin: [0, 0, 0] as [number, number, number], bboxMax: [20, 10, 5] as [number, number, number], volume: 1000, area: 700, centroid: [10, 5, 2.5] as [number, number, number] };

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

describe("parseMassProps", () => {
  it("converts to mm, g", () => {
    const m = parseMassProps(value())!;
    near(m.volume, 1000);
    near(m.area, 700);
    near(m.mass!, 7.85);
    m.centerOfMass.forEach((x, i) => near(x, [10, 5, 2.5][i]));
  });

  it("leaves out the mass at the default density", () => {
    const m = parseMassProps(value({ mass: 0.001 }))!;
    assert.ok(m && !("mass" in m));
    assert.ok(!("mass" in parseMassProps(value({ mass: 0 }))!));
  });

  it("rejects anything else", () => {
    const numbers = value().split(", ");
    assert.equal(parseMassProps(numbers.slice(1).join(", ")), undefined);
    assert.equal(parseMassProps([...numbers, "0"].join(", ")), undefined);
    for (const bad of ["", "x", "NaN", "Infinity", "1e999"]) {
      assert.equal(parseMassProps(numbers.map((x, i) => (i === 7 ? bad : x)).join(", ")), undefined, bad);
    }
    // Saved with two decimals: nothing left of the volume.
    assert.equal(parseMassProps("0.00, 0.00, -0.00, 0.00, 0.01, 0.21, 0.00, 0.00, 0.00, 0.00, -0.00, 0.00, 1.000000, 0.000000"), undefined);
    assert.equal(parseMassProps("1,".repeat(1_000_000)), undefined);
  });
});

describe("massPropsOf", () => {
  const of = (props: Parameters<typeof value>[0], configuration: number | undefined = 2, stats = STATS) =>
    massPropsOf({ "SW-MassProp-Config-2": value(props) }, configuration, stats);

  it("reads the active configuration", () => {
    assert.ok(of({}));
    assert.equal(of({}, 0), undefined);
    assert.equal(massPropsOf({ "SW-MassProp-Config-2": value() }, undefined, STATS), undefined);
    assert.equal(massPropsOf(undefined, 2, STATS), undefined);
    assert.equal(massPropsOf({}, 2, STATS), undefined);
    assert.equal(massPropsOf({ "SW-MassProp-Config-2": value() }, 2, undefined), undefined);
  });

  it("wants the volume within 1.25 % of the mesh", () => {
    assert.ok(of({ volume: 1.012e-6 }));
    assert.ok(of({ volume: 0.988e-6 }));
    assert.equal(of({ volume: 1.013e-6 }), undefined);
    assert.equal(of({ volume: 0.987e-6 }), undefined);
    assert.equal(of({}, 2, { ...STATS, volume: 0 }), undefined);
  });

  it("wants the area within 1.5 % of the mesh", () => {
    assert.ok(of({ area: 7.1e-4 }));
    assert.ok(of({ area: 6.9e-4 }));
    assert.equal(of({ area: 7.11e-4 }), undefined);
    assert.equal(of({ area: 6.89e-4 }), undefined);
    // Outdated: a similar volume, half as much surface again.
    const cube = { bboxMin: [0, 0, 0], bboxMax: [100, 100, 100], volume: 1e6, area: 6e4, centroid: [50, 50, 50] } as typeof STATS;
    const com = [0.05, 0.05, 0.05];
    assert.ok(of({ com, volume: 1e-3, area: 6e-2 }, 2, cube));
    assert.equal(of({ com, volume: 0.981e-3, area: 9e-2 }, 2, cube), undefined);
    assert.equal(of({ com, volume: 1e-3, area: 9e-2 }, 2, cube), undefined);
  });

  it("wants the centre of mass within 0.25 % of the diagonal of the mesh's", () => {
    // The diagonal is 22.9 mm.
    assert.ok(of({ com: [0.01005, 0.005, 0.0025] }));
    assert.equal(of({ com: [0.01006, 0.005, 0.0025] }), undefined);
    assert.equal(of({ com: [0.01, 0.005, 0.0026] }), undefined);
    const { centroid: _, ...unknown } = STATS;
    assert.equal(of({}, 2, unknown as typeof STATS), undefined);
  });
});

describe("material tree", () => {
  const tree = parseMaterialTree(`<m:materials xmlns:m="x"><classification name="Steel">
      <material name="solidworks materials|1.4301" matid="1"><physicalproperties><DENS value="7900.0"/></physicalproperties></material>
      <material name="own"><physicalproperties><DENS value="-5"/></physicalproperties></material>
    </classification><configurationslist>
      <configuration name="Default" material="solidworks materials|1.4301|1"/>
      <configuration name="Other" material="solidworks materials|own|2"/>
    </configurationslist></m:materials>`);

  it("finds the density of a configuration's material", () => {
    assert.deepEqual(materialOf(tree, { name: "Default", material: "1.4301" }), { name: "1.4301", density: 7.9 });
    assert.deepEqual(materialOf(tree, { name: "Default" }), { name: "1.4301", density: 7.9 });
    assert.deepEqual(materialOf(tree, { name: "Other" }), { name: "own" });
    assert.deepEqual(materialOf(undefined, { name: "Default", material: "PEEK" }), { name: "PEEK" });
    assert.equal(materialOf(tree, { name: "Third" }), undefined);
    assert.equal(materialOf(tree, undefined), undefined);
    assert.equal(parseMaterialTree("junk"), undefined);
  });
});

describe("isMeshStale", () => {
  const container = (streams: Record<string, Uint8Array>): SwContainer => {
    const entries = Object.entries(streams).map(([name, data]) => ({ name, size: data.length, compressedSize: 0, read: async () => data }));
    return { kind: "zip", entries, find: () => undefined };
  };
  const display = (n: number) => ({ "_DL_VERSION_19000/DLUpdateStamp": new Uint8Array([...u32(n), 0, 0]) });
  const model = (n: number) => ({ ModelStamps: new Uint8Array(u32(0x61d72a20, n, 5)) });

  it("compares the two stamps", async () => {
    assert.equal(await isMeshStale(container({ ...display(105), ...model(105) })), false);
    assert.equal(await isMeshStale(container({ ...display(105), ...model(113) })), true);
  });

  it("does not guess when one is missing or short", async () => {
    assert.equal(await isMeshStale(container({ ...display(105) })), false);
    assert.equal(await isMeshStale(container({ ...model(105) })), false);
    assert.equal(await isMeshStale(container({ ...model(105), "_DL_VERSION_1/DLUpdateStamp": new Uint8Array(3) })), false);
    // Far more than a stamp.
    assert.equal(await isMeshStale(container({ ...model(105), "_DL_VERSION_1/DLUpdateStamp": new Uint8Array(100_000) })), false);
  });
});

describe("sample parts", { skip: skipWithoutDecoder }, () => {
  it("exactly two have a stale mesh, and the mass fits the rest", async () => {
    const truth = readDecoderTruth<{ volumen_mm3: number }>("wahrheit_testdaten");
    const stale: string[] = [];
    const withMass: string[] = [];
    for (const name of decoderPartNames()) {
      const r = await parseSwFile(readDecoderPart(name));
      const issues = r.issues?.map((i) => i.code) ?? [];
      if (issues.includes("stale-mesh")) {
        stale.push(name);
        assert.equal(r.massProps, undefined, name);
      }
      if (r.massProps) {
        withMass.push(name);
        assert.ok(Math.abs(r.massProps.volume / truth[name].volumen_mm3 - 1) < 1e-4, name);
        // Mass and material were saved independently.
        assert.ok(Math.abs(r.massProps.mass! / r.massProps.volume / (r.material!.density! / 1000) - 1) < 1e-3, name);
      }
    }
    assert.deepEqual(stale, ["Sr220106_10RevB", "Sr220106_15RevB"]);
    assert.deepEqual(withMass, ["Sr220106_13RevB", "Sr220513_01RevB", "Sr261102_01"]);
  });
});

const CAD = ["Baugr1.sldasm", "Baugr2.sldasm", "Baugr3.sldasm", "Teil.sldprt", "wuerfel.sldprt", "wuerfel_L20.sldprt", "wuerfel_R10.sldprt", "zylinder.sldprt"];

describe("CAD-Viewer fixtures", { skip: skipUnless(...CAD) }, () => {
  it("all have mass properties, none a material", async () => {
    for (const name of CAD) {
      const r = await parseSwFile(readFixture(name));
      assert.ok(r.massProps, name);
      assert.equal(r.massProps.mass, undefined, name);
      assert.equal(r.material, undefined, name);
      assert.equal(r.issues, undefined, name);
    }
    const bore = (await parseSwFile(readFixture("wuerfel_L20.sldprt"))).massProps!;
    near(bore.volume, 1_000_000 - Math.PI * 100 * 100);
  });
});
