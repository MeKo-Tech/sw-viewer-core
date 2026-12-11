import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSwInWorker, SwParseTimeoutError, SwWorkerStartError } from "../src/client.ts";
import { transferables, type SwParseReply } from "../src/protocol.ts";
import type { SwParseResult } from "../src/types.ts";

class FakeWorker {
  onmessage: ((ev: MessageEvent<SwParseReply>) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  terminated = false;
  private readonly replies: SwParseReply[];
  constructor(replies: SwParseReply[]) {
    this.replies = replies;
  }
  postMessage() {
    for (const data of this.replies) {
      queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<SwParseReply>));
    }
  }
  terminate() {
    this.terminated = true;
  }
}

const result = { kind: "part" as const, meshes: [], warnings: [] };

test("resolves with the result and terminates the worker", async () => {
  const w = new FakeWorker([{ type: "parsing" }, { type: "done", result }]);
  let parsing = false;
  const r = await parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), {
    onParsing: () => {
      parsing = true;
    },
  });
  assert.deepEqual(r, result);
  assert.ok(parsing);
  assert.ok(w.terminated);
});

test("rejects with the worker's error", async () => {
  const w = new FakeWorker([{ type: "error", error: "bad file" }]);
  await assert.rejects(parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8)), /bad file/);
  assert.ok(w.terminated);
});

test("times out and terminates", async () => {
  const w = new FakeWorker([{ type: "parsing" }]);
  await assert.rejects(
    parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { timeoutMs: 10 }),
    SwParseTimeoutError,
  );
  assert.ok(w.terminated);
});

/** Posts each reply after its delay in milliseconds. */
class SlowWorker extends FakeWorker {
  private readonly schedule: [number, SwParseReply][];
  constructor(...schedule: [number, SwParseReply][]) {
    super([]);
    this.schedule = schedule;
  }
  override postMessage() {
    for (const [ms, data] of this.schedule) {
      setTimeout(() => this.terminated || this.onmessage?.({ data } as MessageEvent<SwParseReply>), ms);
    }
  }
}

test("the parse timeout starts when the worker does", async () => {
  const w = new SlowWorker([80, { type: "parsing" }], [100, { type: "done", result }]);
  const r = await parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { timeoutMs: 60 });
  assert.deepEqual(r, result);
});

test("a second parsing message does not extend the timeout", async () => {
  const w = new SlowWorker([0, { type: "parsing" }], [30, { type: "parsing" }], [2000, { type: "done", result }]);
  const t0 = performance.now();
  await assert.rejects(
    parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { timeoutMs: 50 }),
    SwParseTimeoutError,
  );
  assert.ok(performance.now() - t0 < 1000);
});

test("a worker that does not start is not a parse timeout", async () => {
  const w = new FakeWorker([]);
  await assert.rejects(
    parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { startTimeoutMs: 10 }),
    (e: unknown) => e instanceof SwWorkerStartError && !(e instanceof SwParseTimeoutError),
  );
  assert.ok(w.terminated);
});

test("resolves when a worker posts only the result", async () => {
  const w = new SlowWorker([20, { type: "done", result }]);
  const r = await parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { timeoutMs: 5 });
  assert.deepEqual(r, result);
  assert.ok(w.terminated);
});

test("rejects and terminates when the buffer cannot be sent", async () => {
  const w = new FakeWorker([]);
  w.postMessage = () => {
    throw new DOMException("detached", "DataCloneError");
  };
  await assert.rejects(parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8)), /detached/);
  assert.ok(w.terminated);
});

test("transfers the large preview, once when shared", () => {
  const bytes = Uint8Array.of(1, 2, 3);
  const large: SwParseResult = { kind: "drawing", meshes: [], warnings: [], previewLarge: { bytes, type: "image/bmp" } };
  assert.deepEqual(transferables(large), [bytes.buffer]);
  assert.deepEqual(transferables({ ...large, preview: bytes }), [bytes.buffer]);
});

test("aborts and terminates", async () => {
  const w = new FakeWorker([{ type: "parsing" }]);
  const ac = new AbortController();
  const p = parseSwInWorker(() => w as unknown as Worker, new ArrayBuffer(8), { signal: ac.signal });
  ac.abort(new Error("closed"));
  await assert.rejects(p, /closed/);
  assert.ok(w.terminated);
});

test("transfers shared geometry for repeated assembly instances", () => {
  const geometry = {
    positions: Float32Array.of(1, 2, 3),
    normals: Float32Array.of(0, 0, 1),
    indices: Uint32Array.of(0),
  };
  const result: SwParseResult = {
    kind: "assembly",
    meshes: [{ ...geometry, name: "Part-1" }, { ...geometry, name: "Part-2" }],
    warnings: [],
  };

  const received = structuredClone(result, { transfer: transferables(result) });
  assert.equal(received.meshes[0].positions.buffer, received.meshes[1].positions.buffer);
  assert.deepEqual(received.meshes[1].positions, Float32Array.of(1, 2, 3));
});
