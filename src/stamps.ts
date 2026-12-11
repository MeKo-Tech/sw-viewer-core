// Is the display mesh older than the model? SolidWorks counts model changes:
// `ModelStamps` holds the current count (u32 at 4), `_DL_VERSION_<n>/DLUpdateStamp` the
// count the display lists were made at (u32 at 0). They differ when the file was saved
// without rebuilding the display.

import { readOptionalEntry, STREAM_LIMITS, type SwContainer, type SwEntry } from "./container.ts";

const readU32 = async (entry: SwEntry | undefined, at: number) => {
  const b = await readOptionalEntry(entry, STREAM_LIMITS.stamp);
  return b && b.length >= at + 4 ? new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true) : undefined;
};

/** true when both stamps are there and differ. */
export const isMeshStale = async (c: SwContainer): Promise<boolean> => {
  const entry = (name: RegExp) => c.entries.find((e) => name.test(e.name));
  const [model, display] = await Promise.all([
    readU32(entry(/(^|\/)ModelStamps$/i), 4),
    readU32(entry(/(^|\/)DLUpdateStamp$/i), 0),
  ]);
  return model !== undefined && display !== undefined && display !== model;
};
