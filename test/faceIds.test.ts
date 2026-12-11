// Feature ids of the faces: the id strings, the scan for them, and all faces of the
// decoder repo's parts against the features SolidWorks reports.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openSwContainer } from "../src/container.ts";
import { buildBodyMesh, scanFaceTables } from "../src/displayMesh.ts";
import { parseFaceId, readFaceIds } from "../src/faceIds.ts";
import { parseSwFile } from "../src/parse.ts";
import { decoderPartNames, readDecoderPart, readDecoderTruth, skipWithoutDecoder } from "./fixtures.ts";
import { cstring, faceRecord, faceTable } from "./swFile.ts";

const TRIANGLE = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];

describe("parseFaceId", () => {
  it("reads the feature", () => {
    assert.deepEqual(parseFaceId("moFilletSurfIdRep_c,450,1, \n"), { featureId: 450 });
  });

  it("takes the smallest leading id of a merged face, as a number", () => {
    const text = "moEndFace3IntSurfIdRep_c,1436,0,0,0, \nmoEndFaceSurfIdRep_c,259,1,1, \nmoFromSktEntSurfIdRep_c,907,6, \n";
    assert.deepEqual(parseFaceId(text), { featureId: 259 });
  });

  it("does not mistake the copied face of a pattern for the feature", () => {
    const text = "moCirPatternSurfIdRep2_c,457,1,0,<moFilletSurfIdRep_c,45,2>, \n";
    assert.deepEqual(parseFaceId(text), { featureId: 457, seedFeatureId: 45 });
  });

  it("follows nested patterns to the innermost feature", () => {
    const text = "moMirPatternSurfIdRep_c,536,<moLPatternSurfIdRep_c,936,1,0,<moWzdHoleSurfIdRep_c,327,1,0>>, \n";
    assert.deepEqual(parseFaceId(text), { featureId: 536, seedFeatureId: 327 });
  });

  it("takes the seed from the line that names the feature", () => {
    const text = "moCirPatternSurfIdRep2_c,457,1,0,<moFilletSurfIdRep_c,450,2>, \nmoEndFaceSurfIdRep_c,59,1,1, \n";
    assert.deepEqual(parseFaceId(text), { featureId: 59 });
  });

  it("knows an id without a feature from other strings", () => {
    assert.deepEqual(parseFaceId("moOtherIdRep_c,-1,0, \n"), {});
    assert.equal(parseFaceId("solidworks materials|Steel|232"), undefined);
    assert.equal(parseFaceId(""), undefined);
  });
});

describe("readFaceIds", () => {
  const read = (...records: Uint8Array[]) => {
    const stream = new Uint8Array(Buffer.concat(records));
    return readFaceIds(stream, scanFaceTables(stream));
  };

  it("gives each face the id behind its table", () => {
    const ids = read(
      faceRecord(TRIANGLE, "moEndFaceSurfIdRep_c,34,0,0, \n"),
      faceRecord(TRIANGLE),
      Buffer.concat([faceTable(TRIANGLE), cstring("Steel"), cstring("moFilletSurfIdRep_c,37,1, \n")])
    );
    assert.deepEqual(ids, [{ featureId: 34 }, undefined, { featureId: 37 }]);
  });

  it("reads ids longer than 254 characters", () => {
    const lines = Array.from({ length: 60 }, (_, i) => `moFromSktEntSurfIdRep_c,${99 - i},6, \n`).join("");
    assert.deepEqual(read(faceRecord(TRIANGLE, lines)), [{ featureId: 40 }]);
  });

  it("ignores a string that reaches past the record", () => {
    const cut = cstring("moFilletSurfIdRep_c,37,1, \n").subarray(0, 40);
    assert.deepEqual(read(Buffer.concat([faceTable(TRIANGLE), cut]), faceRecord(TRIANGLE)), [undefined, undefined]);
  });

  it("stays linear on overlapping string headers", () => {
    // Each header announces 30000 characters of "mo" + header + header …
    const header = Buffer.from([0xff, 0xfe, 0xff, 0xff, 0x30, 0x75, 0x6d, 0, 0x6f, 0, 0, 0xd8]);
    const start = performance.now();
    assert.deepEqual(read(faceTable(TRIANGLE), Buffer.alloc(12_000_000, header)), [undefined]);
    assert.ok(performance.now() - start < 3000);
  });
});

interface TruthFace { feature: string; feature_typ: string; typ: string; radius?: number }
interface TruthPart { koerper: { flaechen: TruthFace[] }[] }

describe("faces of the sample parts", { skip: skipWithoutDecoder }, () => {
  const truth = skipWithoutDecoder ? {} : readDecoderTruth<TruthPart>("wahrheit_flaechen_testdaten");
  const facesOf = (name: string) => truth[name].koerper.flatMap((b) => b.flaechen);

  it("name the feature SolidWorks names, in the same order", async () => {
    let total = 0;
    for (const name of decoderPartNames()) {
      const r = await parseSwFile(readDecoderPart(name));
      const names = new Map(r.features?.map((f) => [f.id, f.name]));
      const actual = r.meshes[0].faceRanges!.map((f) => names.get(f.featureId!));
      assert.deepEqual(actual, facesOf(name).map((f) => f.feature), name);
      assert.equal(r.meshes[0].faces?.length, actual.length, name);
      total += actual.length;
    }
    assert.equal(total, 1044);
  });

  it("the seed of a pattern or mirror has a face of the same form", async () => {
    let checked = 0;
    let merged = 0;
    for (const name of decoderPartNames()) {
      const faces = facesOf(name);
      const r = await parseSwFile(readDecoderPart(name));
      const names = new Map(r.features?.map((f) => [f.id, f.name]));
      r.meshes[0].faceRanges!.forEach((range, i) => {
        const face = faces[i];
        assert.equal(range.seedFeatureId !== undefined, /Pattern$/.test(face.feature_typ), `${name} face ${i}`);
        if (range.seedFeatureId === undefined) return;
        const seed = faces.filter((f) => f.feature === names.get(range.seedFeatureId!));
        // The original's own faces can be merged away completely.
        if (!seed.length) merged++;
        else {
          const same = (f: TruthFace) => f.typ === face.typ && Math.abs((f.radius ?? 0) - (face.radius ?? 0)) < 1e-7;
          assert.ok(seed.some(same), `${name} face ${i}`);
          checked++;
        }
      });
    }
    assert.deepEqual([checked, merged], [337, 10]);
  });

  it("drops the second copy of a threaded face", async () => {
    for (const [name, dropped] of [["Sr220106_13RevB", 13], ["Sr220513_01RevB", 16], ["Sr261102_01", 16]] as const) {
      const bytes = readDecoderPart(name);
      const scanned = scanFaceTables(await openSwContainer(bytes).find("Contents/DisplayLists")!.read());
      const mesh = (await parseSwFile(bytes)).meshes[0];
      assert.equal(scanned.length - mesh.faceRanges!.length, dropped, name);
      assert.ok(mesh.positions.length < buildBodyMesh(scanned)!.positions.length, name);
    }
  });
});
