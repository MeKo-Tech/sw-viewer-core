// Checks the decoded display mesh of every sample part against the volume SolidWorks
// itself reports (tests/wahrheit_testdaten.json in Solidworks-File-Decoder).
//
// The sample parts are not part of this repo. Point SW_DECODER_REPO at a checkout of
// MeKo-Tech/Solidworks-File-Decoder; without it the sample tests are skipped.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { containerKind } from "../src/container.ts";
import { signedVolume } from "../src/displayMesh.ts";
import { parseSwFile } from "../src/parse.ts";
import { cstring, faceRecord, swFile, u32 } from "./swFile.ts";

const repo = process.env.SW_DECODER_REPO;
const testdata = repo ? join(repo, "testdaten") : "";
const truthFile = repo ? join(repo, "tests/wahrheit_testdaten.json") : "";
const haveSamples = !!repo && existsSync(testdata) && existsSync(truthFile);

/** Tessellation always cuts a little off curved faces; 1.5 % covers the coarsest sample. */
const TOLERANCE = 0.015;

/** Parts whose stored display mesh is older than the exact solid (SolidWorks saved
 *  without rebuilding the display). Listed in the decoder repo's docs/TESTERGEBNISSE.md. */
const STALE_DISPLAY_MESH = new Set(["Sr220106_10RevB", "Sr220106_15RevB"]);

describe("container", () => {
  it("rejects non-SolidWorks data", () => {
    assert.equal(containerKind(new Uint8Array(64)), "unknown");
  });
  it("detects the pre-2015 OLE2 container", () => {
    const ole = new Uint8Array(64);
    ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    assert.equal(containerKind(ole), "ole2");
  });
});

describe("a synthetic part", () => {
  const square = (z: number) => [[0, 0, z], [0.01, 0, z], [0, 0.01, z], [0.01, 0.01, z]];
  const keyWords = `<Keywords><Configuration id="0" Name="Default" Material="PEEK"/>` +
    `<Extrusion id="24" Name="Boss1"><Dimension Name="D1">10</Dimension></Extrusion><Feature id="37" Name="Fillet1" Type="Fillet"/></Keywords>`;
  const streams = {
    "Contents/Config-0-Partition": "x",
    "Contents/DisplayLists": new Uint8Array(Buffer.concat([
      faceRecord(square(0), "moEndFaceSurfIdRep_c,24,0,0, \n"),
      faceRecord([1, 3, 0, 2].map((i) => square(0.01)[i])),
      faceRecord(square(0.01), "moMirPatternSurfIdRep_c,37,<moEndFaceSurfIdRep_c,24,0,0>, \n"),
    ])),
    "ThirdPtyStore/VisualStates": new Uint8Array(Buffer.concat([
      Buffer.from("moVisualProperties_c"), Buffer.from([255, 0, 0, 0]), Buffer.alloc(8), cstring(""), Buffer.alloc(80),
    ])),
    "docProps/ISolidWorksInformation.xml": `<P><property name="SW-MassProp-Config-0"><lpstr>1</lpstr></property></P>`,
    "swXmlContents/KeyWords": keyWords,
    "swXmlContents/MATERIALTREE": `<m><material name="x|PEEK"><DENS value="1310"/></material></m>`,
    ModelStamps: new Uint8Array(u32(0, 7, 0)),
    "_DL_VERSION_19000/DLUpdateStamp": new Uint8Array(u32(7, 0)),
  };

  it("has features, material and faces without the duplicate", async () => {
    const r = await parseSwFile(swFile(streams));
    assert.equal(r.kind, "part");
    assert.deepEqual(r.warnings, []);
    assert.deepEqual(r.meshes[0].faceRanges, [
      { start: 0, count: 6, featureId: 24 },
      { start: 6, count: 6, featureId: 37, seedFeatureId: 24 },
    ]);
    assert.equal(r.meshes[0].faces?.length, 2);
    assert.deepEqual(r.meshes[0].color, [1, 0, 0]);
    assert.deepEqual(r.features?.map((f) => f.name), ["Boss1", "Fillet1"]);
    assert.deepEqual(r.configurations, [{ id: 0, name: "Default", material: "PEEK", active: true }]);
    assert.deepEqual(r.material, { name: "PEEK", density: 1.31 });
    assert.equal(r.issues, undefined);
    assert.deepEqual(structuredClone(r), r);
  });

  it("is a part whatever the case of its streams", async () => {
    const r = await parseSwFile(swFile({ "Contents/config-0-Partition": "x", "Contents/DisplayLists": streams["Contents/DisplayLists"] }));
    assert.equal(r.kind, "part");
    assert.equal(r.features, undefined);
  });

  it("reports a stale mesh", async () => {
    const r = await parseSwFile(swFile({ ...streams, ModelStamps: new Uint8Array(u32(0, 8, 0)) }));
    assert.deepEqual(r.issues, [{ code: "stale-mesh", severity: "warning" }]);
    assert.match(r.warnings[0], /out of date/);
  });

  it("reports a missing mesh", async () => {
    const { "Contents/DisplayLists": _, ...rest } = streams;
    const r = await parseSwFile(swFile({ ...rest, ModelStamps: new Uint8Array(u32(0, 8, 0)) }));
    assert.deepEqual(r.issues?.map((i) => i.code), ["mesh-missing"]);
    assert.equal(r.warnings.length, 1);
  });

  it("keeps the mesh when any other stream is damaged", async () => {
    const full = await parseSwFile(swFile(streams));
    for (const name of Object.keys(streams).filter((n) => n !== "Contents/DisplayLists")) {
      const junk = await parseSwFile(swFile({ ...streams, [name]: Uint8Array.from({ length: 64 }, (_, i) => (i * 37) & 255) }));
      assert.deepEqual(junk.meshes[0]?.positions, full.meshes[0].positions, name);
      // Wrong CRC: the entry cannot be read at all.
      const file = swFile({ [name]: streams[name as keyof typeof streams], ...streams });
      file[8 + 14] ^= 0xff;
      const broken = await parseSwFile(file);
      assert.deepEqual(broken.meshes[0]?.positions, full.meshes[0].positions, name);
    }
  });
});

describe("oversized streams", () => {
  const part = (kb: number) => swFile({
    "Contents/Config-0-Partition": "x",
    "swXmlContents/KeyWords": `<Keywords><Configuration id="0" Name="Default"/><Extrusion id="24" Name="Boss1"/></Keywords>` + " ".repeat(kb * 1024),
    "docProps/custom.xml": `<P><property name="A"><lpstr>1</lpstr></property></P>` + " ".repeat(kb * 1024),
  });

  it("count as absent", async () => {
    const small = await parseSwFile(part(1024));
    assert.deepEqual(small.properties, { A: "1" });
    assert.equal(small.features?.length, 1);
    const large = await parseSwFile(part(16 * 1024));
    assert.equal(large.properties, undefined);
    assert.equal(large.features, undefined);
  });
});

describe("sample parts", { skip: !haveSamples && "SW_DECODER_REPO not set" }, () => {
  const truth: Record<string, { volumen_mm3: number }> = haveSamples
    ? JSON.parse(readFileSync(truthFile, "utf8"))
    : {};
  const parts = haveSamples
    ? readdirSync(testdata).filter((f) => f.toLowerCase().endsWith(".sldprt"))
    : [];

  for (const file of parts) {
    const name = file.replace(/\.sldprt$/i, "");
    it(name, async () => {
      const r = await parseSwFile(new Uint8Array(readFileSync(join(testdata, file))));
      assert.equal(r.kind, "part");
      assert.ok(r.preview && r.preview[1] === 0x50, "PNG thumbnail present");
      assert.equal(r.meshes.length, 1);
      const mesh = r.meshes[0];
      assert.equal(mesh.indices.length % 3, 0);
      assert.ok(mesh.indices.every((i) => i < mesh.positions.length / 3));
      assert.ok(!mesh.color || mesh.color.every((v) => v >= 0 && v <= 1), "body color in range");

      const expected = truth[name]?.volumen_mm3;
      assert.ok(expected, `truth volume for ${name}`);
      const deviation = signedVolume(mesh) / expected - 1;
      if (STALE_DISPLAY_MESH.has(name)) {
        assert.ok(Math.abs(deviation) > TOLERANCE, "known stale mesh now matches – update the list");
      } else {
        assert.ok(
          Math.abs(deviation) < TOLERANCE,
          `volume deviates ${(deviation * 100).toFixed(2)} %`
        );
      }
    });
  }
});
