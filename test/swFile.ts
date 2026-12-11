// Small synthetic SolidWorks files: a 2015+ container with the given streams, and the
// pieces of a Contents/DisplayLists stream.
import { crc32, deflateRawSync } from "node:zlib";

const MARKER = [0x14, 0x00, 0x06, 0x00, 0x08, 0x00];

const bytesOf = (data: Uint8Array | string) => (typeof data === "string" ? new TextEncoder().encode(data) : data);

/** Local headers with the SolidWorks marker and nibble-swapped names, without a central directory. */
export const swFile = (streams: Record<string, Uint8Array | string>): Uint8Array => {
  const parts: Uint8Array[] = [Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 4])];
  for (const [name, content] of Object.entries(streams)) {
    const data = bytesOf(content);
    const rawName = Buffer.from(name).map((x) => ((x & 0x0f) << 4) | (x >> 4));
    const compressed = deflateRawSync(data);
    const header = Buffer.alloc(4 + 26);
    header.set(MARKER, 4);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(rawName.length, 26);
    parts.push(header, rawName, compressed);
  }
  return new Uint8Array(Buffer.concat(parts));
};

export const u32 = (...values: number[]) => {
  const b = Buffer.alloc(4 * values.length);
  values.forEach((x, i) => b.writeUInt32LE(x, 4 * i));
  return b;
};

/** MFC Unicode CString. */
export const cstring = (value: string) => {
  const n = value.length;
  const length = n < 255 ? Buffer.from([n]) : Buffer.from([255, n & 255, n >> 8]);
  return Buffer.concat([Buffer.from([0xff, 0xfe, 0xff]), length, Buffer.from(value, "utf16le")]);
};

const floats = (values: number[]) => {
  const b = Buffer.alloc(4 * values.length);
  values.forEach((x, i) => b.writeFloatLE(x, 4 * i));
  return b;
};

/** Face table of one triangle strip through `points` (metres), normals along +z. */
export const faceTable = (points: number[][]) =>
  Buffer.concat([
    u32(4, 8, 2, 1, points.length),
    u32(12, 100, 2, points.length), floats(points.flat()),
    u32(12, 100, 2, points.length), floats(points.flatMap(() => [0, 0, 1])),
  ]);

/** Face record: the table, then the face's id twice (nothing without an id). */
export const faceRecord = (points: number[][], id?: string) =>
  Buffer.concat([
    faceTable(points),
    Buffer.alloc(24),
    ...(id ? [cstring(id), Buffer.alloc(40), cstring(id)] : []),
    Buffer.alloc(8),
  ]);
