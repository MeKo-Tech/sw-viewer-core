// Which feature made a face. Behind its face table, a face record in Contents/DisplayLists
// repeats the face's id as an MFC Unicode CString with one line per face the model merged
// into it:
//
//   moFilletSurfIdRep_c,450,1, \n
//   moCirPatternSurfIdRep2_c,457,1,0,<moFilletSurfIdRep_c,450,2>, \n
//
// The number after the class name is the id of the feature, the same as in
// swXmlContents/KeyWords. A merged face belongs to the feature with the smallest id. A
// pattern or mirror wraps the id of the face it copied in <…>, possibly more than once;
// the innermost one names the feature the copies started from.

import { type FaceTess, faceTableEnd } from "./displayMesh.ts";
import { readMfcUnicodeString } from "./mfc.ts";

export interface FaceId {
  /** Absent when the id names no feature. */
  featureId?: number;
  seedFeatureId?: number;
}

const LEADING_ID = /^mo\w*_c,(\d{1,9})(?!\d)/;
const FACE_ID = /^<?mo\w*_c,/;

/** Parses a face's id string; undefined when the string is something else. */
export const parseFaceId = (text: string): FaceId | undefined => {
  if (!FACE_ID.test(text)) return;
  let featureId = Infinity;
  let from = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const id = Number(LEADING_ID.exec(line)?.[1]);
    if (id > 0 && id < featureId) {
      featureId = id;
      from = line;
    }
  }
  if (!from) return {};
  const inner = LEADING_ID.exec(from.slice(from.lastIndexOf("<") + 1));
  const seed = from.includes("<") && inner ? Number(inner[1]) : 0;
  return { featureId, ...(seed > 0 && seed !== featureId ? { seedFeatureId: seed } : {}) };
};

/** `FF FE FF`, length, then UTF-16 starting with `mo` or `<`: worth decoding. */
const looksLikeId = (b: Uint8Array, at: number) => {
  if (b[at] !== 0xff || b[at + 1] !== 0xfe || b[at + 2] !== 0xff) return false;
  const start = b[at + 3] === 0xff ? at + 6 : at + 4;
  const c = b[start];
  return b[start + 1] === 0 && (c === 0x3c || (c === 0x6d && b[start + 2] === 0x6f && b[start + 3] === 0));
};

/** Longest id string read, in UTF-16 units (the samples stay below 1000). */
const MAX_ID_LENGTH = 0xfffe;

/**
 * The id of each face, undefined for a face without one. Reads every byte behind the
 * face tables at most twice: what looks like an id is skipped whether it parses or not.
 */
export const readFaceIds = (stream: Uint8Array, faces: readonly FaceTess[]): (FaceId | undefined)[] =>
  faces.map((face, index) => {
    const record = stream.subarray(faceTableEnd(face), faces[index + 1]?.offset ?? stream.length);
    let at = record.indexOf(0xff);
    while (at >= 0 && at + 8 <= record.length) {
      let next = at + 1;
      if (looksLikeId(record, at)) {
        const long = record[at + 3] === 0xff;
        const length = long ? record[at + 4] | (record[at + 5] << 8) : record[at + 3];
        const end = at + (long ? 6 : 4) + 2 * length;
        if (length <= MAX_ID_LENGTH && end <= record.length) {
          const text = readMfcUnicodeString(record.subarray(at, end), 0);
          const id = text && parseFaceId(text.value);
          if (id) return id;
          next = end;
        }
      }
      at = record.indexOf(0xff, next);
    }
    return undefined;
  });
