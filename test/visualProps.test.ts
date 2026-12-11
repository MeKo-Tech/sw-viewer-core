import assert from "node:assert/strict";
import { test } from "node:test";
import { scanFaceTables } from "../src/displayMesh.ts";
import { readBodyColor, readFaceColors } from "../src/visualProps.ts";

const record = (rgb: number[], texture: string) => {
  const name = new TextEncoder().encode("moVisualProperties_c");
  const tex = [0xff, 0xfe, 0xff, texture.length, ...[...texture].flatMap((ch) => [ch.charCodeAt(0), 0])];
  return new Uint8Array([1, 2, 3, ...name, ...rgb, 0, 0, 0, 0, 0, 0xc0, 0xc0, 0xc0, 0, ...tex, 0, 0]);
};

test("reads a plain appearance color", () => {
  assert.deepEqual(readBodyColor(record([0xca, 0xd1, 0xee], "")), [0xca / 255, 0xd1 / 255, 0xee / 255]);
});

test("reports a textured appearance as unknown", () => {
  assert.equal(readBodyColor(record([0xff, 0xff, 0xff], "texture")), undefined);
});

test("returns undefined without a record", () => {
  assert.equal(readBodyColor(new Uint8Array(32)), undefined);
});

const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};

const cString = (value: string) =>
  Buffer.concat([Buffer.from([0xff, 0xfe, 0xff, value.length]), Buffer.from(value, "utf16le")]);

const faceTable = Buffer.concat([
  Buffer.from("0400000008000000020000000100000003000000", "hex"),
  Buffer.from("0c000000640000000200000003000000", "hex"), Buffer.alloc(36),
  Buffer.from("0c000000640000000200000003000000", "hex"), Buffer.alloc(36),
]);

/** A face's own appearance: COLORREF, names, six doubles, texture flag and what follows. */
const appearance = ({ flag = 0, texture = "", material = "", rest = Buffer.alloc(60) } = {}) => Buffer.concat([
  Buffer.from("01000000ffffffff3480", "hex"),
  Buffer.from("d020800000000000c0c0c000", "hex"),
  cString(texture), cString(material), Buffer.alloc(6 * 8),
  u32(flag), rest,
]);

const faceRecord = (
  bytes = appearance(), scope = 0, closingId = "moEndFaceSurfIdRep_c,36,1,0, \n",
) => Buffer.concat([
  faceTable,
  cString("moEndFaceSurfIdRep_c,36,1,0, \n"), bytes,
  u32(1), u32(0xffffffff), u32(scope), u32(54), u32(0),
  cString(closingId),
]);

const faceColors = (stream: Buffer) => readFaceColors(stream, scanFaceTables(stream));

test("reads a plain local appearance between matching face IDs", () => {
  const stream = Buffer.concat([faceTable, faceRecord(), faceTable]);
  assert.deepEqual([...faceColors(stream)], [[1, [0xd0 / 255, 0x20 / 255, 0x80 / 255]]]);
});

test("omits a textured face appearance, with or without a texture name", () => {
  assert.equal(faceColors(faceRecord(appearance({ flag: 1, texture: "Thread", material: "Steel" }))).size, 0);
  assert.equal(faceColors(faceRecord(appearance({ flag: 1, material: "Steel" }))).size, 0);
});

test("reads a plain appearance whatever follows the texture flag", () => {
  assert.equal(faceColors(faceRecord(appearance({ material: "Steel" }))).size, 1);
  assert.equal(faceColors(faceRecord(appearance({ rest: Buffer.alloc(7, 0xee) }))).size, 1);
});

test("omits colors for inherited body appearances in face records", () => {
  assert.equal(faceColors(faceRecord(appearance(), 2)).size, 0);
});

test("omits an appearance when its face IDs differ", () => {
  assert.equal(faceColors(faceRecord(appearance(), 0, "moEndFaceSurfIdRep_c,36,7,0, \n")).size, 0);
});

test("omits ambiguous or truncated appearance data", () => {
  assert.equal(faceColors(faceRecord(Buffer.concat([appearance(), appearance()]))).size, 0);
  assert.equal(faceColors(faceRecord(appearance().subarray(0, 43))).size, 0);
});

test("stays fast on a stream full of overlapping long strings", () => {
  // Every 16 bytes starts a string to the end of the stream, invalid by its last unit.
  const filler = Buffer.alloc(2_000_000);
  for (let at = 0; at + 16 <= filler.length; at += 16) {
    filler.set([0xff, 0xfe, 0xff, 0xff, 0xff, 0xff], at);
    filler.writeUInt32LE((filler.length - at - 10) >> 1, at + 6);
  }
  filler.writeUInt16LE(0xd800, filler.length - 2);
  const t0 = performance.now();
  assert.equal(faceColors(Buffer.concat([faceTable, filler])).size, 0);
  assert.ok(performance.now() - t0 < 5000, "took too long");
});
