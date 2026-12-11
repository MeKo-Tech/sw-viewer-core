import assert from "node:assert/strict";
import { test } from "node:test";
import { SwParseTimeoutError, SwWorkerStartError } from "../src/client.ts";
import type { SwParseReply } from "../src/protocol.ts";
import { parseSource, toArrayBuffer } from "../src/react/useSwParse.ts";
import { swFile } from "./swFile.ts";

const bytes = (buf: ArrayBuffer) => [...new Uint8Array(buf)];

test("ArrayBuffer input is copied into a new buffer", async () => {
  const src = new Uint8Array([1, 2, 3, 4]).buffer;
  const out = await toArrayBuffer(src);
  assert.ok(out instanceof ArrayBuffer);
  assert.notEqual(out, src);
  assert.deepEqual(bytes(out), [1, 2, 3, 4]);
});

test("Uint8Array subarray view returns exactly the view's bytes", async () => {
  const backing = new Uint8Array([9, 9, 1, 2, 3, 9]);
  const view = backing.subarray(2, 5);
  assert.ok(view.byteOffset > 0);
  const out = await toArrayBuffer(view);
  assert.notEqual(out, backing.buffer);
  assert.equal(out.byteLength, 3);
  assert.deepEqual(bytes(out), [1, 2, 3]);
});

test("Blob input is read", async () => {
  const out = await toArrayBuffer(new Blob([new Uint8Array([5, 6, 7])]));
  assert.ok(out instanceof ArrayBuffer);
  assert.deepEqual(bytes(out), [5, 6, 7]);
});

test("transferring the result leaves the input intact", async () => {
  const src = new Uint8Array([1, 2, 3, 4]).buffer;
  const out = await toArrayBuffer(src);
  structuredClone(out, { transfer: [out] });
  assert.equal(out.byteLength, 0, "result was detached");
  assert.equal(src.byteLength, 4);
  assert.deepEqual(bytes(src), [1, 2, 3, 4]);

  const view = new Uint8Array([7, 8, 9, 10]).subarray(1);
  const out2 = await toArrayBuffer(view);
  structuredClone(out2, { transfer: [out2] });
  assert.equal(view.buffer.byteLength, 4);
  assert.deepEqual([...view], [8, 9, 10]);
});

// ---------- failures ----------

/** A worker that answers with `replies`, and nothing more. */
const worker = (...replies: SwParseReply[]) => () => {
  const w = {
    onmessage: null as ((ev: { data: SwParseReply }) => void) | null,
    postMessage: () => replies.forEach((data) => queueMicrotask(() => w.onmessage?.({ data }))),
    terminate: () => {},
  };
  return w as unknown as Worker;
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const withPreview = swFile({ PreviewPNG: PNG });
const broken: SwParseReply = { type: "error", error: "broken" };

test("a parsed file has no error", async () => {
  const result = { kind: "part" as const, meshes: [], warnings: [] };
  assert.deepEqual(await parseSource(withPreview, worker({ type: "parsing" }, { type: "done", result })), { status: "done", result });
});

test("a failed file comes with its thumbnail", async () => {
  const s = await parseSource(withPreview, worker({ type: "parsing" }, broken));
  assert.ok(s.status === "error");
  assert.equal(s.error.message, "broken");
  assert.deepEqual([s.preview?.type, [...(s.preview?.bytes ?? [])]], ["image/png", [...PNG]]);
});

test("a worker that does not start leaves the thumbnail readable", async () => {
  const s = await parseSource(withPreview, worker(), { startTimeoutMs: 5 });
  assert.ok(s.status === "error" && s.error instanceof SwWorkerStartError && s.preview);
  const none = await parseSource(withPreview, () => {
    throw new Error("no workers here");
  });
  assert.ok(none.status === "error" && none.preview);
});

test("after a timeout the file is not touched again", async () => {
  let reads = 0;
  const source = { arrayBuffer: () => (reads++, toArrayBuffer(withPreview)) } as unknown as Blob;
  const s = await parseSource(source, worker({ type: "parsing" }), { timeoutMs: 5 });
  assert.ok(s.status === "error" && s.error instanceof SwParseTimeoutError);
  assert.equal(s.preview, undefined);
  assert.equal(reads, 1);
});

test("a file without a thumbnail, or no SolidWorks file at all, just fails", async () => {
  for (const source of [swFile({ Other: "x" }), new Uint8Array([1, 2, 3])]) {
    const s = await parseSource(source, worker(broken));
    assert.ok(s.status === "error");
    assert.equal(s.error.message, "broken");
    assert.ok(!("preview" in s));
  }
});

test("an aborted parse does not read the thumbnail", async () => {
  const controller = new AbortController();
  controller.abort();
  const s = await parseSource(withPreview, worker(broken), { signal: controller.signal });
  assert.ok(s.status === "error" && !s.preview);
});
