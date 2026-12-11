// Decoder for the tessellated display mesh in the "Contents/DisplayLists" entry.
// Layout: docs/format.md. Derived from hex inspection of sample files; validated by
// comparing the enclosed mesh volume with the volume SolidWorks reports.

import type { SwMesh } from "./types.ts";

/** Channel header: item size, kind, flags, item count (all u32 LE). */
const KIND_INT = 8;
const KIND_FLOAT = 100;
const FLAGS = 2;
/** SolidWorks stores metres; the viewers (and STEP) work in millimetres. */
const M_TO_MM = 1000;
/** Hard cap on decoded vertices so a crafted file can't exhaust memory. */
export const MAX_VERTICES = 8_000_000;

export interface FaceTess {
  /** Byte offset of the face table in the stream (diagnostics). */
  offset: number;
  stripLengths: Uint32Array;
  positions: Float32Array;
  normals: Float32Array;
}

const isChannel = (
  v: DataView,
  at: number,
  itemSize: number,
  kind: number,
  count?: number
) =>
  at + 16 <= v.byteLength &&
  v.getUint32(at, true) === itemSize &&
  v.getUint32(at + 4, true) === kind &&
  v.getUint32(at + 8, true) === FLAGS &&
  (count === undefined || v.getUint32(at + 12, true) === count);

const readFloats = (v: DataView, at: number, n: number) => {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = v.getFloat32(at + 4 * i, true);
  }
  return out;
};

/**
 * Finds every face table: a strip-length channel (u32) immediately followed by a
 * position and a normal channel (float32×3) whose vertex count equals the sum of
 * the strip lengths. Scanning for this signature is robust against the surrounding
 * MFC records, which we don't need to understand to draw the part.
 *
 * Throws once the faces found so far exceed `maxVertices` in total, before the
 * face that crosses the cap is copied, so a crafted stream cannot allocate more
 * than the cap allows. The strip lengths of candidates that are no face table can
 * overlap, so summing them has a budget of one pass over the stream; real files
 * stay far below it.
 */
export const scanFaceTables = (
  stream: Uint8Array,
  maxVertices = MAX_VERTICES
): FaceTess[] => {
  const v = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const faces: FaceTess[] = [];
  const end = stream.byteLength - 16;
  let total = 0;
  let budget = stream.byteLength;
  let o = 0;
  while (o <= end) {
    // Cheap first-byte test before the full header check.
    if (stream[o] !== 4 || !isChannel(v, o, 4, KIND_INT)) {
      o++;
      continue;
    }
    const k = v.getUint32(o + 12, true);
    const posAt = o + 16 + 4 * k;
    // The three headers first: only a real face table gets as far as the sum.
    if (k === 0 || k > 1_000_000 || !isChannel(v, posAt, 12, KIND_FLOAT)) {
      o++;
      continue;
    }
    const n = v.getUint32(posAt + 12, true);
    const norAt = posAt + 16 + 12 * n;
    if (n === 0 || norAt + 16 + 12 * n > stream.byteLength || !isChannel(v, norAt, 12, KIND_FLOAT, n)) {
      o++;
      continue;
    }
    let sum = 0;
    let i = 0;
    for (; i < k && sum <= n; i++) sum += v.getUint32(o + 16 + 4 * i, true);
    budget -= i;
    if (budget < 0) throw new Error("malformed display mesh");
    if (i < k || sum !== n) {
      o++;
      continue;
    }
    total += n;
    if (total > maxVertices) {
      throw new Error(`display mesh too large (more than ${maxVertices} vertices)`);
    }
    const stripLengths = new Uint32Array(k);
    for (let s = 0; s < k; s++) stripLengths[s] = v.getUint32(o + 16 + 4 * s, true);
    faces.push({
      offset: o,
      stripLengths,
      positions: readFloats(v, posAt + 16, 3 * n),
      normals: readFloats(v, norAt + 16, 3 * n),
    });
    o = norAt + 16 + 12 * n;
  }
  return faces;
};

/** Offset just past a face table's normals, where the rest of its record starts. */
export const faceTableEnd = (f: FaceTess) =>
  f.offset + 3 * 16 + 4 * (f.stripLengths.length + f.positions.length + f.normals.length);

const boundingBox = (f: FaceTess) => {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < f.positions.length; i++) {
    const k = i % 3;
    const x = f.positions[i];
    if (x < box[k]) box[k] = x;
    if (x > box[k + 3]) box[k + 3] = x;
  }
  return box;
};

/** Bounding box as a key, to the micrometre. */
const boxKey = (f: FaceTess) => boundingBox(f).map((x) => Math.round(x * 1e6)).join(",");

/** Area and centroid of a face's triangles, NaN for a face without area. */
const areaAndCentroid = ({ positions: p, stripLengths }: FaceTess) => {
  let area = 0;
  const sum = [0, 0, 0];
  let at = 0;
  for (const length of stripLengths) {
    for (let a = at; a + 6 < at + 3 * length; a += 3) {
      const u = [0, 1, 2].map((k) => p[a + 3 + k] - p[a + k]);
      const v = [0, 1, 2].map((k) => p[a + 6 + k] - p[a + k]);
      const t = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      area += t;
      for (let k = 0; k < 3; k++) sum[k] += (t * (p[a + k] + p[a + 3 + k] + p[a + 6 + k])) / 3;
    }
    at += 3 * length;
  }
  return { area, centroid: sum.map((x) => x / area) };
};

/** How far two copies of a face may be apart, in area and in the position of the centroid
 *  (against the bounding box's diagonal). They are cut into different triangles, yet the
 *  samples differ by no more than 0.003 %. */
const DUPLICATE_TOLERANCE = 0.01;
/** Faces compared per bounding box (the samples need one), so that a crafted file with one
 *  box for all its faces does not take quadratic time. */
const MAX_CANDIDATES = 16;

/**
 * Indices of duplicate faces: SolidWorks stores the cylinder under a cosmetic thread a
 * second time, without the id every other face has. Such a face is dropped when one with
 * an id has the same bounding box, area and centroid. The box alone is not enough: the
 * two triangles of a split square share it, and their area. `hasId` tells which faces
 * carry an id.
 */
export const duplicateFaces = (faces: readonly FaceTess[], hasId: (index: number) => boolean): Set<number> => {
  const out = new Set<number>();
  const anonymous = faces.flatMap((_, i) => (hasId(i) ? [] : [i]));
  if (!anonymous.length || anonymous.length === faces.length) return out;
  const keys = anonymous.map((i) => boxKey(faces[i]));
  const candidates = new Map<string, ReturnType<typeof areaAndCentroid>[]>(keys.map((key) => [key, []]));
  faces.forEach((f, i) => {
    const list = hasId(i) ? candidates.get(boxKey(f)) : undefined;
    if (list && list.length < MAX_CANDIDATES) list.push(areaAndCentroid(f));
  });
  anonymous.forEach((i, n) => {
    const list = candidates.get(keys[n])!;
    if (!list.length) return;
    const box = boundingBox(faces[i]);
    const diagonal = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]);
    const { area, centroid } = areaAndCentroid(faces[i]);
    const same = list.some(
      (x) =>
        Math.abs(x.area - area) <= DUPLICATE_TOLERANCE * area &&
        Math.hypot(...x.centroid.map((c, k) => c - centroid[k])) <= DUPLICATE_TOLERANCE * diagonal
    );
    if (same) out.add(i);
  });
  return out;
};

/** Triangles of a strip list, as an index count. */
const indexCount = (strips: Uint32Array) => {
  let n = 0;
  for (const len of strips) n += 3 * Math.max(0, len - 2);
  return n;
};

/** Triangle strips → triangle list from `at` on. Every second triangle flips its winding. */
const stripIndices = (strips: Uint32Array, base: number, out: Uint32Array, at: number) => {
  let b = base;
  for (const len of strips) {
    for (let i = 0; i + 2 < len; i++) {
      const odd = i % 2;
      out[at++] = b + i + odd;
      out[at++] = b + i + 1 - odd;
      out[at++] = b + i + 2;
    }
    b += len;
  }
  return at;
};

/**
 * All faces merged into one mesh in millimetres. `faceRanges` keeps the index
 * range of every face so a viewer can pick or highlight single faces later.
 */
export const buildBodyMesh = (faces: FaceTess[]): SwMesh | null => {
  const vertexCount = faces.reduce((s, f) => s + f.positions.length / 3, 0);
  if (vertexCount === 0) {
    return null;
  }
  const positions = new Float32Array(3 * vertexCount);
  const normals = new Float32Array(3 * vertexCount);
  const indices = new Uint32Array(faces.reduce((s, f) => s + indexCount(f.stripLengths), 0));
  const faceRanges: SwMesh["faceRanges"] = [];
  let base = 0;
  let start = 0;
  for (const f of faces) {
    for (let i = 0; i < f.positions.length; i++) {
      positions[3 * base + i] = f.positions[i] * M_TO_MM;
    }
    normals.set(f.normals, 3 * base);
    const end = stripIndices(f.stripLengths, base, indices, start);
    faceRanges.push({ start, count: end - start });
    start = end;
    base += f.positions.length / 3;
  }
  return { positions, normals, indices, faceRanges };
};

/** Signed volume of a closed, outward-wound mesh (mm³ for a mesh in mm). */
export const signedVolume = (m: Pick<SwMesh, "positions" | "indices">) => {
  const p = m.positions;
  let v = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = 3 * m.indices[t];
    const b = 3 * m.indices[t + 1];
    const c = 3 * m.indices[t + 2];
    v +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
};
