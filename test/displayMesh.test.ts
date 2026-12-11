// Face-table scanner against small synthetic streams, built here so the tests need
// no sample parts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildBodyMesh, duplicateFaces, scanFaceTables } from "../src/displayMesh.ts";

/** One face table: a strip-length channel (u32) followed by a position and a
 *  normal channel (float32×3), each with the 16-byte header the scanner expects. */
const faceTable = (stripLengths: number[]) => {
  const n = stripLengths.reduce((s, x) => s + x, 0);
  const d = new Uint8Array(16 + 4 * stripLengths.length + 2 * (16 + 12 * n));
  const v = new DataView(d.buffer);
  const header = (at: number, itemSize: number, kind: number, count: number) => {
    v.setUint32(at, itemSize, true);
    v.setUint32(at + 4, kind, true);
    v.setUint32(at + 8, 2, true);
    v.setUint32(at + 12, count, true);
  };
  header(0, 4, 8, stripLengths.length);
  stripLengths.forEach((len, i) => v.setUint32(16 + 4 * i, len, true));
  const posAt = 16 + 4 * stripLengths.length;
  header(posAt, 12, 100, n);
  for (let i = 0; i < 3 * n; i++) {
    v.setFloat32(posAt + 16 + 4 * i, i, true);
  }
  header(posAt + 16 + 12 * n, 12, 100, n);
  return d;
};

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

describe("scanFaceTables", () => {
  it("finds every face table in the stream", () => {
    const stream = concat(new Uint8Array(5), faceTable([3]), faceTable([4]));

    const faces = scanFaceTables(stream);

    assert.equal(faces.length, 2);
    assert.equal(faces[0]?.positions.length, 9);
    assert.deepEqual([...(faces[1]?.stripLengths ?? [])], [4]);
  });

  it("accepts faces up to the vertex cap", () => {
    const stream = concat(faceTable([3]), faceTable([3]));

    assert.equal(scanFaceTables(stream, 6).length, 2);
  });

  it("throws once the faces together exceed the vertex cap", () => {
    // Each face stays under the cap; only the running total crosses it.
    const stream = concat(faceTable([3]), faceTable([3]));

    assert.throws(() => scanFaceTables(stream, 5), /display mesh too large/);
  });

  it("rejects strip lengths that do not add up", () => {
    const bad = faceTable([3, 4]);
    new DataView(bad.buffer).setUint32(16, 2, true);
    assert.equal(scanFaceTables(concat(bad, faceTable([3]))).length, 1);
  });

  // `groups` runs of strip-length headers, 16 bytes apart, whose strips all reach to the
  // position channel behind their run, so every header passes all header checks.
  const overlapping = (groups: number, headers: number, n: number) => {
    const size = 16 * headers + 16;
    const out = new Uint8Array(groups * size + 16 + 24 * n);
    const v = new DataView(out.buffer);
    const put = (at: number, ...values: number[]) => values.forEach((x, i) => v.setUint32(at + 4 * i, x, true));
    for (let g = 0; g < groups; g++) {
      const posAt = g * size + 16 * headers;
      for (let i = 0; i < headers; i++) put(g * size + 16 * i, 4, 8, 2, 4 * (headers - i - 1));
      put(posAt, 12, 100, 2, n);
      put(posAt + 16 + 12 * n, 12, 100, 2, n);
    }
    return out;
  };

  it("does not sum overlapping candidates over and over", () => {
    assert.throws(() => scanFaceTables(overlapping(300, 200, 84_000)), /malformed display mesh/);
    // With a small vertex count no sum gets far, however many strips there are.
    const start = performance.now();
    assert.deepEqual(scanFaceTables(overlapping(1, 200_000, 100_000)), []);
    assert.ok(performance.now() - start < 2000);
  });
});

describe("buildBodyMesh", () => {
  it("turns strips into triangles with alternating winding", () => {
    const mesh = buildBodyMesh(scanFaceTables(concat(faceTable([4, 2, 3]), faceTable([3]))))!;
    assert.deepEqual([...mesh.indices], [0, 1, 2, 2, 1, 3, 6, 7, 8, 9, 10, 11]);
    assert.deepEqual(mesh.faceRanges, [{ start: 0, count: 9 }, { start: 9, count: 3 }]);
  });

  it("gives no mesh without faces", () => {
    assert.equal(buildBodyMesh([]), null);
  });
});

describe("duplicateFaces", () => {
  const face = (...positions: number[]) => ({
    offset: 0,
    stripLengths: Uint32Array.of(positions.length / 3),
    positions: Float32Array.from(positions),
    normals: new Float32Array(positions.length),
  });
  const face2 = (...points: number[][]) => face(...points.flat());
  /** The same rectangle, split along its one and its other diagonal. */
  const thread = face2([0, 0, 0], [0.01, 0, 0.03], [0, 0.02, 0], [0.01, 0.02, 0.03]);
  const copy = face2([0.01, 0, 0.03], [0.01, 0.02, 0.03], [0, 0, 0], [0, 0.02, 0]);
  const faces = [thread, copy, face2([1, 1, 1], [2, 2, 2], [1, 2, 1])];

  it("finds a face without an id in the box of one with an id", () => {
    assert.deepEqual([...duplicateFaces(faces, (i) => i !== 0)], [0]);
  });

  it("keeps it when only faces without an id share the box", () => {
    assert.deepEqual([...duplicateFaces(faces, (i) => i === 2)], []);
    assert.deepEqual([...duplicateFaces(faces, () => false)], []);
    assert.deepEqual([...duplicateFaces(faces, () => true)], []);
  });

  it("allows for rounding in the box", () => {
    const moved = (by: number) => ({ ...thread, positions: thread.positions.map((x) => x + by) });
    assert.deepEqual([...duplicateFaces([moved(1e-8), copy], (i) => i === 1)], [0]);
    assert.deepEqual([...duplicateFaces([moved(1e-5), copy], (i) => i === 1)], []);
  });

  it("keeps a face of another size or place in the same box", () => {
    const [a, b, c, d] = [[0, 0, 0], [0.01, 0, 0], [0, 0.01, 0], [0.01, 0.01, 0]];
    const square = face2(a, b, c, d);
    // A triangle has half the area. Two that make up the square have the same.
    assert.deepEqual([...duplicateFaces([face2(a, b, c), square], (i) => i === 1)], []);
    assert.deepEqual([...duplicateFaces([face2(a, b, c), face2(d, c, b)], (i) => i === 1)], []);
    assert.deepEqual([...duplicateFaces([face2(a, b, c), face2(d, c, b), face2(b, c, a)], (i) => i > 0)], [0]);
    // 0.5 % smaller: a corner cut off. 2 %: no copy.
    const cut = (x: number) => face2([0, 0, 0], [0.01 - x, 0, 0], [0, 0.01, 0], [0.01, x, 0], [0.01, 0.01, 0]);
    assert.deepEqual([...duplicateFaces([cut(0.001), square], (i) => i === 1)], [0]);
    assert.deepEqual([...duplicateFaces([cut(0.002), square], (i) => i === 1)], []);
  });

  it("does not compare every face with every other", () => {
    const many = Array.from({ length: 40_000 }, () => face2([0, 0, 0], [0.01, 0, 0], [0, 0.01, 0]));
    const start = performance.now();
    many.push(face2([0.01, 0.01, 0], [0, 0.01, 0], [0.01, 0, 0]));
    assert.equal(duplicateFaces(many, (i) => i % 2 === 1).size, 20_000);
    assert.ok(performance.now() - start < 2000);
  });

  it("keeps a face without an area", () => {
    const line = face2([0, 0, 0], [0.01, 0, 0], [0, 0, 0]);
    assert.deepEqual([...duplicateFaces([line, line], (i) => i === 1)], []);
  });
});
