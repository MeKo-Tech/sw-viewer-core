// Features and configurations from swXmlContents/KeyWords.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SwContainer } from "../src/container.ts";
import { activeConfiguration, dimensionText, listFeatures, materialName, mostRecentConfiguration, parseKeyWords, readKeyWords } from "../src/keywords.ts";
import { parseSwFile } from "../src/parse.ts";
import { decoderPartNames, readDecoderPart, readDecoderTruth, readFixture, skipUnless, skipWithoutDecoder } from "./fixtures.ts";

const bytes = (s: string) => new TextEncoder().encode(s);

const container = (streams: Record<string, Uint8Array | string>): SwContainer => {
  const entries = Object.entries(streams).map(([name, content]) => {
    const data = typeof content === "string" ? bytes(content) : content;
    return { name, size: data.length, compressedSize: data.length, read: async () => data };
  });
  return { kind: "zip", entries, find: (n) => entries.find((e) => e.name === n) };
};

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<Keywords id="1" Name="Bracket">
  <Configuration id="1" Name="Long" Type="ConfigurationManager" Material="1.4301 (X5CrNi18-10)"/>
  <Configuration id="0" Name="Default" Description="short" Material="Material &lt;not specified&gt;"/>
  <Extrusion id="101" Name="Cut-Extrude1" Dissectable="true" DissectableChildren="90,91"><Dimension Name="D1">4</Dimension></Extrusion>
  <Feature id="-1" Name="" Type="Sheet-Metal Master"/>
  <Feature id="1" Name="Annotations" Type="Annotations"/>
  <Feature id="11" Name="Steel" Type="Materials"/>
  <Feature id="2" Name="Front Plane" Type="Plane"/>
  <Feature id="37" Name="Fillet1" Type="Fillet"><Dimension Name="D1">R10</Dimension></Feature>
  <Feature id="38" Name="Mirror1" Type="Mirror"/>
  <Feature id="39" Name="Markups" Type="Markups"/>
  <Feature id="40" Name="Notes1___EndTag___" Type="Notes"/>
  <HoleWizard id="60" Name="M4 hole" DissectableChildren="55"/>
  <Note>text</Note>
  <Sketch id="25" Name="Sketch1"><Dimension Name="D1">&lt;MOD-DIAM&gt;3.3</Dimension><Dimension Name="D2"></Dimension></Sketch>
  <Sketch id="5" Name="Origin" Type="Origin"/>
  <Sketch id="55" Name="Sketch2"/>
  <Sketch id="91" Name="Sketch3"/>
</Keywords>`;

describe("dimensionText", () => {
  it("replaces the symbols it knows and drops the others", () => {
    assert.equal(dimensionText("<MOD-DIAM>3.3"), "Ø3.3");
    assert.equal(dimensionText("<mod-diam>6 <MOD-PM> 0.1"), "Ø6 ± 0.1");
    assert.equal(dimensionText("118<MOD-DEG>"), "118°");
    assert.equal(dimensionText("<FONT size=2>2 <MOD-TIMES> 4\n"), "2 × 4");
    assert.equal(dimensionText("360°"), "360°");
    assert.equal(dimensionText("<WHAT>"), "");
    assert.equal(dimensionText("a < b"), "a < b");
  });
});

describe("parseKeyWords", () => {
  it("sorts features by number and reads kind, children and dimensions", () => {
    const { features } = parseKeyWords(bytes(XML))!;
    assert.deepEqual(listFeatures(features, new Set()), [
      { id: 25, name: "Sketch1", kind: "sketch", children: [], dimensions: [{ name: "D1", text: "Ø3.3" }] },
      { id: 37, name: "Fillet1", kind: "other", children: [], dimensions: [{ name: "D1", text: "R10" }] },
      { id: 38, name: "Mirror1", kind: "other", children: [], dimensions: [] },
      { id: 55, name: "Sketch2", kind: "sketch", children: [], dimensions: [] },
      { id: 60, name: "M4 hole", kind: "hole", children: [55], dimensions: [] },
      { id: 91, name: "Sketch3", kind: "sketch", children: [], dimensions: [] },
      // 90 is not in the file.
      { id: 101, name: "Cut-Extrude1", kind: "extrusion", children: [91], dimensions: [{ name: "D1", text: "4" }] },
    ]);
  });

  it("keeps whatever made a face", () => {
    const { features } = parseKeyWords(bytes(XML))!;
    assert.ok(listFeatures(features, new Set([11, 39])).some((f) => f.id === 11));
    const imported = parseKeyWords(bytes(`<Keywords><Feature id="17" Name="Imported1" Type="Imported"/></Keywords>`))!;
    assert.deepEqual(listFeatures(imported.features, new Set([17])).map((f) => f.name), ["Imported1"]);
    assert.deepEqual(listFeatures(imported.features, new Set()), []);
  });

  describe("nesting", () => {
    const list = (links: Record<number, string>) =>
      listFeatures(parseKeyWords(bytes("<Keywords>" + Object.entries(links).map(([id, children]) =>
        `<Sketch id="${id}" Name="s${id}" DissectableChildren="${children}"/>`).join("") + "</Keywords>"))!.features, new Set());
    /** Most features inside one another, outermost included; fails on a cycle. */
    const levels = (features: ReturnType<typeof list>) => {
      const byId = new Map(features.map((f) => [f.id, f]));
      const done = new Map<number, number>();
      const visit = (id: number, above: ReadonlySet<number>): number => {
        assert.ok(!above.has(id), `cycle at ${id}`);
        const known = done.get(id);
        if (known) return known;
        const below = new Set(above).add(id);
        const n = 1 + Math.max(0, ...byId.get(id)!.children.map((c) => visit(c, below)));
        done.set(id, n);
        return n;
      };
      return Math.max(0, ...features.map((f) => visit(f.id, new Set())));
    };
    const chain = (n: number, up = true) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, up ? (i + 1 < n ? `${i + 2}` : "") : i ? `${i}` : ""]));

    it("is at most 64 deep", () => {
      for (const up of [true, false]) {
        assert.equal(levels(list(chain(64, up))), 64);
        for (const n of [65, 10_000]) {
          const features = list(chain(n, up));
          assert.equal(features.length, n);
          assert.equal(levels(features), 64);
          // A link is cut only where it must be.
          assert.equal(features.reduce((s, f) => s + f.children.length, 0), n - Math.ceil(n / 64));
        }
      }
    });

    it("has no cycles", () => {
      assert.deepEqual(list({ 1: "1" })[0].children, []);
      assert.deepEqual(list({ 1: "2", 2: "1" }).map((f) => f.children), [[2], []]);
      assert.equal(levels(list({ 1: "2,3", 2: "3,4", 3: "1,4", 4: "2,5", 5: "" })), 4);
      const ring = { ...chain(10_000), 10_000: "1" };
      assert.equal(levels(list(ring)), 64);
    });

    it("keeps a feature that two others contain", () => {
      assert.deepEqual(list({ 1: "3", 2: "3", 3: "" }).map((f) => f.children), [[3], [3], []]);
    });

    it("stays quick with many links", () => {
      const start = performance.now();
      const all = Array.from({ length: 1000 }, (_, i) => i + 1).join();
      assert.ok(levels(list(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [i + 1, all])))) <= 64);
      assert.ok(performance.now() - start < 4000);
    });
  });

  it("reads configurations, without the material placeholder", () => {
    assert.deepEqual(parseKeyWords(bytes(XML))!.configurations, [
      { id: 0, name: "Default", description: "short" },
      { id: 1, name: "Long", material: "1.4301 (X5CrNi18-10)" },
    ]);
    assert.equal(materialName("Material <nicht festgelegt>"), undefined);
    assert.equal(materialName(" PEEK "), "PEEK");
  });

  it("tolerates a junk byte, also before UTF-16", () => {
    const n = parseKeyWords(bytes(XML))!.features.length;
    assert.equal(parseKeyWords(Uint8Array.from([0x86, ...bytes(XML)]))!.features.length, n);
    assert.equal(parseKeyWords(new Uint8Array(Buffer.concat([Buffer.from([0x86]), Buffer.from(XML, "utf16le")])))!.features.length, n);
  });

  it("survives broken and hostile XML", () => {
    assert.equal(parseKeyWords(new Uint8Array(0)), undefined);
    assert.equal(parseKeyWords(bytes("no xml at all")), undefined);
    assert.ok(parseKeyWords(bytes(XML.slice(0, 900))));
    const odd = parseKeyWords(bytes(
      `<Keywords><Sketch id="1e3" Name="a"/><Sketch id="99999999999" Name="b"/><Sketch Name="c"/><Sketch id="7"/>` +
      `<Sketch id="8" Name="d" DissectableChildren=",,8;x"/><Sketch id="8" Name="again"/></Keywords>`
    ))!;
    assert.deepEqual(odd.features.map((f) => f.name), ["d"]);
    const start = performance.now();
    const many = parseKeyWords(bytes("<Keywords>" + Array.from({ length: 150_000 }, (_, i) => `<Sketch id="${i + 1}" Name="s${i}"/>`).join("")))!;
    assert.ok(many.features.length <= 100_000);
    parseKeyWords(bytes(`<Keywords><Extrusion id="1" Name="x"><Dimension>${"&lt;".repeat(300_000)}</Dimension></Extrusion>`));
    parseKeyWords(bytes("<Keywords>" + "<Configuration>".repeat(50_000)));
    assert.ok(performance.now() - start < 4000);
  });
});

describe("readKeyWords", () => {
  it("finds the stream under other spellings", async () => {
    for (const name of ["swXmlContents/KeyWords", "swXmlContents/Keywords", "SWXMLCONTENTS/KEYWORDS", "KeyWords"]) {
      assert.equal((await readKeyWords(container({ [name]: XML })))?.configurations.length, 2, name);
    }
  });

  it("is undefined without a readable stream", async () => {
    assert.equal(await readKeyWords(container({ "Contents/Other": XML })), undefined);
    assert.equal(await readKeyWords(container({ "swXmlContents/KeyWords": "" })), undefined);
    const broken = container({ "swXmlContents/KeyWords": XML });
    broken.entries[0].read = async () => { throw new Error("CRC"); };
    assert.equal(await readKeyWords(broken), undefined);
    const huge = container({ "swXmlContents/KeyWords": XML });
    huge.entries[0].size = 1 << 30;
    assert.equal(await readKeyWords(huge), undefined);
  });
});

describe("activeConfiguration", () => {
  const two = [{ id: 0, name: "Default" }, { id: 1, name: "Long" }];
  const mark = `<swConfigurationList><swConfiguration id="1" swName="Default" swID="0" swMostRecentConfiguration="NO"/>` +
    `<swConfiguration id="9" swName="Long" swID="1" swMostRecentConfiguration="YES" swModelRef="10"/></swConfigurationList>`;

  it("is the one marked as most recent", async () => {
    assert.equal(mostRecentConfiguration(mark), 1);
    assert.equal(await activeConfiguration(container({ "swXmlContents/Features": mark }), two, undefined), 1);
    assert.equal(await activeConfiguration(container({ "swXmlContents/COMPINSTANCETREE": mark }), two, undefined), 1);
  });

  it("falls back to the only one, the named one or the one with a body", async () => {
    assert.equal(await activeConfiguration(container({}), [two[1]], undefined), 1);
    assert.equal(await activeConfiguration(container({}), two, { "SW-Configuration Name": "Long" }), 1);
    assert.equal(await activeConfiguration(container({ "Contents/Config-1-Partition": "x" }), two, undefined), 1);
    assert.equal(await activeConfiguration(container({ "Contents/Config-1-Partition": "x" }), [], undefined), 1);
  });

  it("is unknown otherwise", async () => {
    assert.equal(await activeConfiguration(container({}), two, { "SW-Configuration Name": "Friday" }), undefined);
    assert.equal(await activeConfiguration(container({ "Contents/Config-7-Partition": "x" }), two, undefined), undefined);
    assert.equal(mostRecentConfiguration(`swMostRecentConfiguration="YES"`), undefined);
    assert.equal(mostRecentConfiguration(`<swConfiguration swMostRecentConfiguration="YES"`), undefined);
  });
});

/** SolidWorks' type names of what is in every part: folders, default planes, the origin. */
const STANDARD = /Folder$|^DetailCabinet$|^OriginProfileFeature$/;

describe("KeyWords of the sample parts", { skip: skipWithoutDecoder }, () => {
  it("lists the features of the tree, without folders and default planes", async () => {
    const truth = readDecoderTruth<{ features: { id: number; name: string; typ: string }[] }>("wahrheit_testdaten");
    const names = decoderPartNames();
    assert.equal(names.length, 28);
    for (const name of names) {
      const r = await parseSwFile(readDecoderPart(name));
      assert.equal(r.configurations?.filter((c) => c.active).length, 1, name);
      const listed = new Map(r.features?.map((f) => [f.id, f.name]));
      const expected = truth[name].features.filter((f) => !STANDARD.test(f.typ) && !(f.typ === "RefPlane" && f.id <= 4));
      for (const f of expected) assert.equal(listed.get(f.id), f.name, `${name} ${f.typ} ${f.id}`);
      for (const f of truth[name].features) {
        if (STANDARD.test(f.typ)) assert.ok(!listed.has(f.id), `${name}: ${f.name} listed`);
      }
      for (const f of r.features!) for (const c of f.children) assert.ok(listed.has(c), `${name}: child ${c}`);
      for (const f of r.features!) for (const d of f.dimensions) assert.doesNotMatch(d.text, /[<>]/, name);
    }
  });

  it("reads configurations, materials and densities", async () => {
    const r = await parseSwFile(readDecoderPart("Sr220513_01RevB"));
    assert.deepEqual(r.configurations?.map((c) => [c.id, c.material, c.active]), [
      [0, "Polyetheretherketon (PEEK)", false],
      [1, "Aluminiumoxid", true],
    ]);
    assert.deepEqual(r.material, { name: "Aluminiumoxid", density: 3.96 });
    assert.equal((await parseSwFile(readDecoderPart("Schiene"))).material, undefined);
  });
});

describe("KeyWords of the assembly and drawing fixtures", { skip: skipUnless("Baugr3.sldasm", "Baugr3.slddrw") }, () => {
  it("gives configurations to the assembly, features to neither", async () => {
    const asm = await parseSwFile(readFixture("Baugr3.sldasm"));
    assert.deepEqual(asm.configurations, [{ id: 0, name: "Standard", active: true }]);
    const drw = await parseSwFile(readFixture("Baugr3.slddrw"));
    for (const r of [asm, drw]) assert.equal(r.features, undefined);
    assert.equal(drw.configurations, undefined);
  });
});
