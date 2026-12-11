// Part color from the first "moVisualProperties_c" record: the class name is
// followed by a Windows COLORREF (bytes R, G, B, 0), 8 more bytes, and then an MFC
// Unicode CString. The body-color reader takes a non-empty string as a texture name:
// it is "" or "texture" in the samples, and those with "texture" (whose texture flag,
// see `plainColor`, is 1) are not shown in the stored color. Face colors: `readFaceColors`.

import type { FaceTess } from "./displayMesh.ts";
import { readMfcUnicodeString } from "./mfc.ts";
import type { Rgb } from "./types.ts";

const CLASS_NAME = new TextEncoder().encode("moVisualProperties_c");

const find = (d: Uint8Array, sig: Uint8Array) => {
  outer: for (let i = 0; i + sig.length <= d.length; i++) {
    for (let j = 0; j < sig.length; j++) {
      if (d[i + j] !== sig[j]) {
        continue outer;
      }
    }
    return i;
  }
  return -1;
};

export const readBodyColor = (stream: Uint8Array): Rgb | undefined => {
  const at = find(stream, CLASS_NAME);
  const c = at + CLASS_NAME.length;
  if (at < 0 || c + 4 > stream.length || stream[c + 3] !== 0) {
    return undefined;
  }
  const t = c + 12;
  const textured =
    t + 4 <= stream.length && stream[t] === 0xff && stream[t + 1] === 0xfe && stream[t + 2] === 0xff && stream[t + 3] > 0;
  if (textured) {
    return undefined;
  }
  return [stream[c] / 255, stream[c + 1] / 255, stream[c + 2] / 255];
};

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Face ids and appearance names are short. The limit keeps a crafted stream full of
 *  overlapping long strings from being decoded over and over. */
const MAX_STRING_BYTES = 4096;

const readShortString = (bytes: Uint8Array, offset: number) => {
  const s = readMfcUnicodeString(bytes.subarray(offset, offset + MAX_STRING_BYTES), 0);
  return s && { value: s.value, nextOffset: offset + s.nextOffset };
};

/** Doubles between an appearance's names and its texture flag; in the samples all in 0…1,
 *  presumably lighting. */
const LIGHTING_DOUBLES = 6;

/**
 * Color of an appearance, from its COLORREF at offset 0 to the texture flag after the
 * names, or undefined when it is textured.
 *
 * The samples show the flag: 1 in every appearance with a texture name (and in one
 * without), 0 in all others, which are body or inherited appearances. They do not show
 * that a face's own appearance with flag 0 is drawn in its COLORREF, since every one
 * they have (104 threads and one unnamed) has flag 1; that is assumed from the bodies.
 */
const plainColor = (bytes: Uint8Array, namesEnd: number): Rgb | undefined => {
  const textureAt = namesEnd + 8 * LIGHTING_DOUBLES;
  if (textureAt + 4 > bytes.length || viewOf(bytes).getUint32(textureAt, true) !== 0) return undefined;
  return [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255];
};

/**
 * Color of the only appearance in `bytes`: u32 1, u32 0xFFFFFFFF, an MFC class tag,
 * then COLORREF, 8 bytes and two CStrings (texture, material). Two appearances are
 * ambiguous and give none; no sample face has two.
 */
const readLocalAppearance = (bytes: Uint8Array): Rgb | undefined => {
  const view = viewOf(bytes);
  let appearance: { bytes: Uint8Array; namesEnd: number } | undefined;
  for (let at = 0; at + 30 <= bytes.length; at++) {
    if (bytes[at] !== 1 || view.getUint32(at, true) !== 1 || view.getUint32(at + 4, true) !== 0xffffffff) {
      continue;
    }
    const classTag = view.getUint16(at + 8, true);
    const colorAt = at + 10;
    if (classTag <= 0x8000 || classTag === 0xffff || bytes[colorAt + 3] !== 0) continue;
    const payload = bytes.subarray(colorAt);
    const name = readShortString(payload, 12);
    const material = name && readShortString(payload, name.nextOffset);
    if (!material) continue;
    if (appearance) return undefined;
    appearance = { bytes: payload, namesEnd: material.nextOffset };
  }
  return appearance && plainColor(appearance.bytes, appearance.namesEnd);
};

/**
 * Color of the appearance between the two copies of a face's id. The 20 bytes before
 * the second copy are u32 1, 0xFFFFFFFF, scope, node id and 0. In the samples the faces
 * with an appearance of their own have scope 0; scope 2 marks an inherited one.
 */
const readFaceColor = (bytes: Uint8Array) => {
  const view = viewOf(bytes);
  const idEnds = new Map<string, number>();
  let hasLocalPair = false;
  let color: Rgb | undefined;
  for (let at = 0; at + 4 <= bytes.length; at++) {
    if (bytes[at] !== 0xff || bytes[at + 1] !== 0xfe || bytes[at + 2] !== 0xff) continue;
    const id = readShortString(bytes, at);
    if (!id) continue;
    if ((id.value.startsWith("mo") || id.value.startsWith("<")) && id.value.endsWith("\n") && id.value.includes("_c,")) {
      const idEnd = idEnds.get(id.value);
      const footer = at - 20;
      // The second copy of the face ID follows the appearance scope and node ID.
      if (idEnd !== undefined && footer >= idEnd &&
          view.getUint32(footer, true) === 1 && view.getUint32(footer + 4, true) === 0xffffffff &&
          view.getUint32(footer + 8, true) === 0 && view.getInt32(footer + 12, true) > 0 &&
          view.getUint32(footer + 16, true) === 0) {
        if (hasLocalPair) return undefined;
        hasLocalPair = true;
        color = readLocalAppearance(bytes.subarray(idEnd, footer));
      }
      idEnds.set(id.value, id.nextOffset);
    }
    at = id.nextOffset - 1;
  }
  return color;
};

/**
 * Plain face overrides from the cached tessellation, by face index. Missing entries
 * inherit the mesh color. None of the sample parts has one, see `plainColor`.
 */
export const readFaceColors = (
  stream: Uint8Array,
  faces: readonly FaceTess[],
  /** Ignored; kept for callers of earlier versions. */
  _version?: number,
) => {
  const colors = new Map<number, Rgb>();
  for (let index = 0; index < faces.length; index++) {
    const face = faces[index];
    const end = faces[index + 1]?.offset ?? stream.length;
    // Three 16-byte headers, then the data for each channel through the normals.
    const start = face.offset + 3 * 16 + 4 * (face.stripLengths.length + face.positions.length + face.normals.length);
    const color = readFaceColor(stream.subarray(start, end));
    if (color) colors.set(index, color);
  }
  return colors;
};
